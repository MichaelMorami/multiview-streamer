// Sprint planning on GitHub. See "Planning a sprint" in CONTRIBUTING.md.
//   setup              make the fields and the project, and put every issue in it. Running it again is harmless.
//   time [issue...]    work out how long finished issues took. The hours count from first work to merge, breaks
//                      included.
//                      With --save, write the minutes to their field Minutes.
//   velocity           compare estimates with the time it took, and print every sprint
// All need the GitHub CLI. Setup needs its owner's: gh auth refresh -h github.com -s user,project
import { execFileSync } from 'node:child_process';

const POINT = 15; // minutes
const BREAK = 30; // A longer silence, in minutes, is a break.
const RETURN = 10; // What reading, testing and thinking take around a break, and after the last step.

const fields = [
  ['Estimate', `Size in points, set before the work starts. A point is ${POINT} minutes`],
  ['Minutes', 'Time it took, breaks left out: work, reading, testing and thinking'],
];

const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
const [, owner, name] = remote.match(/([^/:]+)\/([^/]+?)(?:\.git)?$/) ?? [];
const repo = `repos/${owner}/${name}`;

const gh = (args, body) =>
  JSON.parse(
    execFileSync('gh', body ? [...args, '--input', '-'] : args, {
      encoding: 'utf8',
      input: body && JSON.stringify(body),
      maxBuffer: 2 ** 26,
    }) || 'null',
  );
const api = (path, body) => gh(['api', path], body);

function pages(path) {
  const all = [];
  for (let page = 1; ; page++) {
    const list = api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    all.push(...list);
    if (list.length < 100) return all;
  }
}

const issues = () => pages(`${repo}/issues?state=all`).filter((issue) => !issue.pull_request);
const numberIn = (issue, field) =>
  Number(issue.issue_field_values?.find((v) => v.issue_field_name === field)?.value ?? 0);

function graphql(query, variables) {
  const answer = api('graphql', { query, variables });
  if (answer.errors) throw new Error(answer.errors.map((e) => e.message).join('\n'));
  return answer.data;
}

function setup() {
  const known = api('user/issue-fields');
  const made = fields.map(([called, description]) => {
    const old = known.find((f) => f.name === called);
    if (old && old.data_type !== 'number')
      throw new Error(`The field ${called} exists, but is no number`);
    const field =
      old ??
      api('user/issue-fields', {
        name: called,
        description,
        data_type: 'number',
        visibility: 'all',
      });
    if (field.description !== description)
      gh(['api', '-X', 'PATCH', `user/issue-fields/${field.id}`], { description });
    console.log(`✓ Field ${called}: ${field.id}`);
    return field;
  });

  const find = () =>
    graphql(
      `query ($owner: String!, $name: String!) {
        repository(owner: $owner, name: $name) {
          projectsV2(first: 1) {
            nodes {
              id number url
              views(first: 50) { nodes { name } }
              fields(first: 50) { nodes { ... on ProjectV2FieldCommon { id name } } }
            }
          }
        }
      }`,
      { owner, name },
    ).repository.projectsV2.nodes[0];
  if (!find()) {
    const { number } = gh([
      'project',
      'create',
      '--owner',
      '@me',
      '--title',
      name,
      '--format',
      'json',
    ]);
    execFileSync('gh', ['project', 'link', String(number), '--owner', owner, '--repo', name]);
  }
  const project = find();
  console.log(`✓ Project: ${project.url}`);

  for (const field of made) {
    if (project.fields.nodes.some((c) => c.name === field.name)) continue;
    graphql(
      `mutation ($project: ID!, $field: ID!) {
        createProjectV2IssueField(input: { projectId: $project, issueFieldId: $field }) {
          clientMutationId
        }
      }`,
      { project: project.id, field: field.node_id },
    );
  }

  // Adding an issue that is there already changes nothing.
  const list = issues();
  for (const issue of list) {
    graphql(
      `mutation ($project: ID!, $issue: ID!) {
        addProjectV2ItemById(input: { projectId: $project, contentId: $issue }) {
          clientMutationId
        }
      }`,
      { project: project.id, issue: issue.node_id },
    );
  }
  console.log(`✓ ${list.length} issues`);

  const columns = find().fields.nodes;
  const visibleFieldIds = ['Title', 'Type', 'Milestone', 'Estimate', 'Minutes', 'Labels']
    .map((column) => columns.find((c) => c.name === column)?.id)
    .filter(Boolean);
  for (const [called, filter] of [
    ['Sprints', 'is:issue has:milestone'],
    ['Backlog', 'is:issue is:open no:milestone'],
  ]) {
    if (project.views.nodes.some((v) => v.name === called)) continue;
    const { createProjectV2View: view } = graphql(
      `mutation ($input: CreateProjectV2ViewInput!) {
        createProjectV2View(input: $input) { projectV2View { id } }
      }`,
      {
        input: {
          projectId: project.id,
          name: called,
          layout: 'TABLE_LAYOUT',
          configuration: { visibleFieldIds },
        },
      },
    );
    graphql(
      `mutation ($input: UpdateProjectV2ViewInput!) {
        updateProjectV2View(input: $input) { clientMutationId }
      }`,
      { input: { viewId: view.projectV2View.id, filter } },
    );
  }
  console.log('✓ Views');
  console.log(`Now switch on "Auto-add to project": ${project.url}/workflows`);
}

/** Minutes from the first to the last of these [start, end] times, breaks left out. */
function active(spans) {
  let total = RETURN;
  let end = spans[0]?.[0];
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    const gap = Math.max(0, (from - end) / 60_000);
    total += (gap > BREAK ? RETURN : gap) + Math.max(0, to - Math.max(from, end)) / 60_000;
    end = Math.max(end, to);
  }
  return total;
}

/** When there was work on a pull request: its commits, what was said on it, and its merge. */
function spansOf(pull) {
  const at = (time) => [Date.parse(time), Date.parse(time)];
  const commits = pages(`${repo}/pulls/${pull.number}/commits`).map(({ commit }) => {
    const end = Date.parse(commit.author.date);
    const seconds = Number(commit.message.match(/^Work-Seconds: (\d+)/m)?.[1] ?? 0);
    return [end - seconds * 1000, end];
  });
  const said = pages(`${repo}/issues/${pull.number}/comments`)
    .filter((c) => c.user.type !== 'Bot')
    .map((c) => at(c.created_at));
  return [...commits, ...said, at(pull.created_at), at(pull.merged_at)];
}

/** The time of each issue. A pull request for several issues counts for each in equal parts. */
function timesOf(wanted) {
  const spans = new Map();
  const share = new Map();
  for (const pull of pages(`${repo}/pulls?state=closed`)) {
    if (!pull.merged_at) continue;
    const named = (pull.body ?? '').matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|part of) #(\d+)/gi);
    const numbers = [...new Set([...named].map((m) => Number(m[1])))];
    if (!numbers.some((n) => wanted.has(n))) continue;
    const found = spansOf(pull);
    for (const n of numbers) {
      spans.set(n, [...(spans.get(n) ?? []), ...found]);
      share.set(n, Math.max(share.get(n) ?? 1, numbers.length));
    }
  }
  return [...wanted.values()]
    .filter((issue) => spans.has(issue.number))
    .map((issue) => {
      const list = spans.get(issue.number);
      const opened = Date.parse(issue.created_at);
      const first = Math.min(...list.map(([from]) => from));
      const elapsed = (Math.max(...list.map(([, to]) => to)) - first) / 3_600_000;
      if (first > opened && first - opened < BREAK * 60_000) list.push([opened, opened]);
      return { issue, minutes: Math.round(active(list) / share.get(issue.number)), elapsed };
    });
}

function time() {
  const args = process.argv.slice(3);
  const only = args.filter((a) => a !== '--save').map(Number);
  const all = issues();
  const done = all.filter((i) => i.state_reason === 'completed');
  const wanted = done.filter((i) =>
    only.length ? only.includes(i.number) : !numberIn(i, 'Minutes'),
  );
  const times = timesOf(new Map(wanted.map((i) => [i.number, i])));
  const save = args.includes('--save');
  // Only the owner can look the field up. For others it has to be on an issue already.
  const field =
    save &&
    (all.flatMap((i) => i.issue_field_values ?? []).find((v) => v.issue_field_name === 'Minutes')
      ?.issue_field_id ??
      api('user/issue-fields').find((f) => f.name === 'Minutes').id);
  for (const { issue, minutes, elapsed } of times) {
    console.log(`#${issue.number}\t${minutes} min\t${elapsed.toFixed(1)} h\t${issue.title}`);
    if (save)
      api(`${repo}/issues/${issue.number}/issue-field-values`, {
        issue_field_values: [{ field_id: field, value: minutes }],
      });
  }
}

const median = (list) => list.toSorted((a, b) => a - b)[Math.floor((list.length - 1) / 2)];
const hours = (minutes) => Math.round(minutes / 6) / 10;

function velocity() {
  const sizes = {};
  const sprints = {};
  for (const issue of issues()) {
    const points = numberIn(issue, 'Estimate');
    const minutes = numberIn(issue, 'Minutes');
    const done = issue.state_reason === 'completed';
    if (points && minutes && done) sizes[points] = [...(sizes[points] ?? []), minutes];
    if (!issue.milestone) continue;
    const { title } = issue.milestone;
    sprints[title] ??= {
      issues: 0,
      'without estimate': 0,
      'points planned': 0,
      'points done': 0,
      'hours it took': 0,
      planned: 0,
      took: 0,
    };
    const sprint = sprints[title];
    sprint.issues++;
    if (!points) sprint['without estimate']++;
    sprint['points planned'] += points;
    if (!done) continue;
    sprint['points done'] += points;
    sprint['hours it took'] += minutes;
    if (points && minutes) {
      sprint.planned += points * POINT;
      sprint.took += minutes;
    }
  }
  const rows = Object.entries(sprints)
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([version, { planned, took, ...row }]) => [
      version,
      {
        ...row,
        'hours it took': hours(row['hours it took']),
        'took / estimate': planned ? Math.round((took / planned) * 100) / 100 : '',
      },
    ]);
  console.table(Object.fromEntries(rows));
  const bySize = Object.entries(sizes).map(([points, list]) => [
    `${points} points`,
    {
      issues: list.length,
      'should take, min': points * POINT,
      'half took up to': median(list),
      longest: Math.max(...list),
    },
  ]);
  if (bySize.length) console.table(Object.fromEntries(bySize));
  else console.log('No finished issue has both an estimate and its minutes yet.');
}

const command = { setup, time, velocity }[process.argv[2]];
if (command) command();
else {
  console.error('Usage: planning.mjs setup | time [issue...] [--save] | velocity');
  process.exit(1);
}
