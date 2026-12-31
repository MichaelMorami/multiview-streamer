// Sprint planning on GitHub. See "Planning a sprint" in CONTRIBUTING.md.
//   setup      make the issue fields and the project, and put every issue in it. Running it again is harmless.
//   velocity   print the points and minutes of every sprint
// Both need the GitHub CLI. Setup needs its owner's: gh auth refresh -h github.com -s user,project
import { execFileSync } from 'node:child_process';

const owner = 'MichaelMorami';
const name = 'multiview-streamer';
const title = 'MultiView Streamer';
const fields = [
  ['Estimate', 'Size in points, set before the work starts: 1, 2, 3, 5 or 8'],
  ['Minutes', 'Recorded work, from the work log of its commits'],
];

const gh = (args, body) =>
  JSON.parse(
    execFileSync('gh', body ? [...args, '--input', '-'] : args, {
      encoding: 'utf8',
      input: body && JSON.stringify(body),
      maxBuffer: 2 ** 26,
    }) || 'null',
  );
const post = (path, body) => gh(['api', path], body);

function issues() {
  const all = [];
  for (let page = 1; ; page++) {
    const list = gh(['api', `repos/${owner}/${name}/issues?state=all&per_page=100&page=${page}`]);
    all.push(...list.filter((issue) => !issue.pull_request));
    if (list.length < 100) return all;
  }
}

function graphql(query, variables) {
  const answer = post('graphql', { query, variables });
  if (answer.errors) throw new Error(answer.errors.map((e) => e.message).join('\n'));
  return answer.data;
}

function setup() {
  const known = gh(['api', 'user/issue-fields']);
  const made = fields.map(([called, description]) => {
    const field =
      known.find((f) => f.name === called) ??
      post('user/issue-fields', {
        name: called,
        description,
        data_type: 'number',
        visibility: 'all',
      });
    if (field.data_type !== 'number')
      throw new Error(`The field ${called} exists, but is no number`);
    console.log(`✓ Field ${called}: ${field.id}`);
    return field;
  });

  const { projects } = gh('project list --owner @me --closed --limit 100 --format json'.split(' '));
  const project =
    projects.find((p) => p.title === title) ??
    gh(['project', 'create', '--owner', '@me', '--title', title, '--format', 'json']);
  const number = String(project.number);
  const { user } = graphql(
    `query ($owner: String!, $number: Int!) {
      user(login: $owner) {
        databaseId
        projectV2(number: $number) {
          repositories(first: 50) { nodes { nameWithOwner } }
          views(first: 50) { nodes { name } }
        }
      }
    }`,
    { owner, number: project.number },
  );
  if (!user.projectV2.repositories.nodes.some((r) => r.nameWithOwner === `${owner}/${name}`))
    execFileSync('gh', ['project', 'link', number, '--owner', owner, '--repo', name]);
  console.log(`✓ Project: ${project.url}`);

  const base = `users/${owner}/projectsV2/${number}`;
  const columns = () => gh(['api', `${base}/fields?per_page=100`]);
  const before = columns();
  for (const field of made) {
    if (before.some((c) => c.name === field.name)) continue;
    graphql(
      `mutation ($project: ID!, $field: ID!) {
        createProjectV2IssueField(input: { projectId: $project, issueFieldId: $field }) {
          clientMutationId
        }
      }`,
      { project: project.id, field: field.node_id },
    );
  }

  const ids = Object.fromEntries(columns().map((c) => [c.name, c.id]));
  const visible = ['Title', 'Type', 'Milestone', 'Estimate', 'Minutes', 'Labels', 'Parent issue']
    .map((name) => ids[name])
    .filter(Boolean);
  const view = (called, more) => {
    if (user.projectV2.views.nodes.some((v) => v.name === called)) return;
    post(`users/${user.databaseId}/projectsV2/${number}/views`, {
      name: called,
      layout: 'table',
      visible_fields: visible,
      ...more,
    });
  };
  view('Sprints', { filter: 'is:issue has:milestone', group_by: [ids.Milestone] });
  view('Backlog', { filter: 'is:issue is:open no:milestone' });
  console.log('✓ Columns and views');

  // Adding an issue that is there already changes nothing.
  const list = issues();
  for (const issue of list) {
    gh([
      'project',
      'item-add',
      number,
      '--owner',
      '@me',
      '--url',
      issue.html_url,
      '--format',
      'json',
    ]);
  }
  console.log(`✓ ${list.length} issues`);
  console.log(
    `New issues join by themselves once "Auto-add to project" is on: ${project.url}/workflows`,
  );
}

function velocity() {
  const sprints = new Map();
  for (const issue of issues()) {
    if (!issue.milestone) continue;
    const value = (field) =>
      issue.issue_field_values?.find((v) => v.issue_field_name === field)?.value;
    const version = issue.milestone.title;
    const sprint = sprints.get(version) ?? {
      planned: 0,
      done: 0,
      minutes: 0,
      timed: 0,
      unsized: 0,
    };
    sprints.set(version, sprint);
    const points = Number(value('Estimate') ?? 0);
    const minutes = Number(value('Minutes') ?? 0);
    if (!points) sprint.unsized++;
    sprint.planned += points;
    if (issue.state !== 'closed' || issue.state_reason !== 'completed') continue;
    sprint.done += points;
    sprint.minutes += minutes;
    // Only issues with both numbers say how long a point takes.
    if (points && minutes) sprint.timed += points;
  }
  const rows = [...sprints].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  console.table(
    Object.fromEntries(
      rows.map(([version, s]) => [
        version,
        {
          'points planned': s.planned,
          'points done': s.done,
          minutes: s.minutes,
          'minutes per point': s.timed ? Math.round((s.minutes / s.timed) * 10) / 10 : '',
          'issues without estimate': s.unsized,
        },
      ]),
    ),
  );
}

const command = { setup, velocity }[process.argv[2]];
if (command) command();
else {
  console.error('Usage: planning.mjs setup | velocity');
  process.exit(1);
}
