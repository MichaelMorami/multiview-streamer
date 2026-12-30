// A Playwright reporter for scripts/test-mac.sh. It keeps two lists, with one test on each line:
//   MV_FAILED_TESTS   what failed, to run first the next time. Playwright's own list of failures
//                     (--last-failed) also has every test that did not run after an early stop.
//   MV_REPEATED_TESTS what failed at first and passed when repeated
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const { MV_FAILED_TESTS: failed, MV_REPEATED_TESTS: repeated } = process.env;
const lines = (tests) => tests.map((test) => `${name(test)}\n`).join('');
/** The way that --test-list wants it. */
const name = (test) => test.titlePath().slice(2).join(' › ');

export default class FailedTests {
  onBegin(_, suite) {
    this.suite = suite;
  }

  onEnd() {
    // A file that does not compile gives no tests, and says nothing about the ones on the list.
    const tests = this.suite?.allTests() ?? [];
    if (!tests.length) return;
    let before = [];
    try {
      before = readFileSync(failed, 'utf8').split('\n');
    } catch {
      // Nothing has failed yet.
    }
    // One that is on the list stays there until it passes, also if another one stopped this run.
    const stillOpen = (test) =>
      test.outcome() === 'skipped' &&
      test.expectedStatus !== 'skipped' &&
      before.includes(name(test));
    writeFileSync(
      failed,
      lines(tests.filter((test) => test.outcome() === 'unexpected' || stillOpen(test))),
    );
    appendFileSync(repeated, lines(tests.filter((test) => test.outcome() === 'flaky')));
  }

  printsToStdio() {
    return false;
  }
}
