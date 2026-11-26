// Development only: a fake LanguageModel with the same shape as Chrome's, so
// the Note test page can be exercised without the real model. Loaded only
// when the page is not inside the extension and the URL has ?fake=1.
// One call: it answers by matching sites, and fails on purpose on two calls:
// one invalid JSON answer and one episode number that was not listed.
// Two calls: it answers describe, match and task prompts (told apart by the
// answer schema), with the 4th describe answer invalid JSON on purpose.

const tokensOf = (text) => Math.ceil(String(text).length / 4);

function answerFor(prompt) {
  const episodes = [];
  for (const m of prompt.matchAll(/^(\d+)\. "(.*?)" \(last active [^;]*; sites: (.*?)\)/gm)) {
    episodes.push({ id: Number(m[1]), title: m[2], sites: m[3].split(', ') });
  }
  const head = prompt.match(/^New activity, .*?(?:\(sites: (.*?)\))?:$/m);
  const sites = head?.[1] ? head[1].split(', ') : [];
  const activity = prompt.slice(prompt.indexOf('New activity'));
  let best = null;
  let bestScore = 0;
  for (const ep of episodes) {
    const score = sites.filter((s) => ep.sites.includes(s)).length;
    if (score > bestScore) [best, bestScore] = [ep, score];
  }
  const verbs = [];
  for (const [word, verb] of [
    ['typed', 'typed into a form'],
    ['clicked', 'clicked through'],
    ['copied', 'copied text'],
    ['pasted', 'pasted text'],
    ['selected', 'highlighted text'],
    ['submitted', 'submitted a form'],
    ['chose', 'picked options'],
  ]) {
    if (activity.includes(`  ${word} `)) verbs.push(verb);
  }
  const where = sites[0] || 'a page';
  const did = verbs.length ? verbs.slice(0, 3).join(', ') : 'looked around';
  const wantsSubject = /first "subject"/.test(prompt);
  return {
    ...(wantsSubject ? { subject: `Activity on ${where.replace(/^www\./, '')}` } : {}),
    episode: best ? best.id : 0,
    title: best ? best.title : `Work on ${where.replace(/^www\./, '')}`,
    note: `The person ${did} on ${where}.`,
  };
}

// What a two-call prompt is asking for, from the answer schema it is sent with.
const kindOf = (schema) => {
  const keys = Object.keys(schema?.properties || {});
  if (keys.includes('same_task')) return 'match';
  if (keys.includes('about')) return 'task';
  if (keys.length === 2 && keys.includes('subject')) return 'describe';
  return 'one';
};

const LINE = /^\d\d:\d\d:\d\d {2}tab \d+ {2}(.*?) {2}(\S+) /;

function describeAnswer(prompt) {
  const counts = new Map();
  const verbs = new Set();
  for (const line of prompt.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    verbs.add(m[2]);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'a page';
  const where = top.length > 40 ? `${top.slice(0, 39)}…` : top;
  const did = ['typed', 'clicked', 'copied', 'pasted', 'selected', 'submitted', 'chose'].filter((v) => verbs.has(v));
  return { subject: `Work on ${where}`, note: `The person ${did.length ? did.slice(0, 3).join(', ') : 'looked around'} on ${where}.` };
}

const longWords = (text) => new Set((String(text).toLowerCase().match(/\p{L}{5,}/gu) || []).filter((w) => !['person', 'there', 'their', 'working'].includes(w)));

/** Default match answer: true when the task and the new activity share a word of 5+ letters. */
export function defaultMatch(prompt) {
  const [task, activity = ''] = prompt.split('\nNew activity: ');
  const a = longWords(activity.split('\n')[0]);
  return [...longWords(task)].some((w) => a.has(w));
}

function taskAnswer(prompt) {
  const pages = (prompt.split('Fields typed into:')[0].split('What the person did:')[0].match(/^- (.+)$/gm) || []).map((l) => l.slice(2));
  const first = pages[0] && pages[0] !== '(none)' ? pages[0] : 'some pages';
  return { title: `Task on ${first.length > 30 ? `${first.slice(0, 29)}…` : first}`, about: `The person is working with ${pages.slice(0, 3).join(', ') || 'some pages'}.` };
}

// names: 'context' gives the session Chrome 156's contextWindow / contextUsage /
// measureContextUsage(); 'input' the earlier inputQuota / inputUsage / measureInputUsage().
// Two-call options: clone (sessions offer clone(), default true), describeInvalidAt
// (the nth describe answer is invalid JSON), matchAnswer(prompt, n) returning true,
// false, 'fail' (the call throws) or 'invalid' (invalid JSON), taskAnswer(prompt, n)
// returning an answer object or 'fail'. `stats` counts creates, clones and calls by kind.
export function createFakeLanguageModel({
  delayMs = 150,
  inputQuota = 1150,
  invalidJsonAt = 4,
  badEpisodeAt = 9,
  names = 'context',
  clone = true,
  describeInvalidAt = 4,
  matchAnswer = null,
  taskAnswer: taskFn = null,
} = {}) {
  let calls = 0;
  const stats = { creates: 0, clones: 0, one: 0, describe: 0, match: 0, task: 0 };
  const wait = (ms, signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
        },
        { once: true },
      );
    });

  function makeSession(system) {
    const usage =
      names === 'input'
        ? { inputQuota, inputUsage: tokensOf(system), measureInputUsage: async (text) => tokensOf(text) }
        : { contextWindow: inputQuota, contextUsage: tokensOf(system), measureContextUsage: async (text) => tokensOf(text) };
    const session = {
      ...usage,
      prompt(text, { signal, responseConstraint } = {}) {
        const kind = kindOf(responseConstraint);
        if (kind === 'one') {
          calls++;
          stats.one++;
          const n = calls;
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              if (n === invalidJsonAt) return resolve('{"episode": 1, "title": "Unfinished');
              const answer = answerFor(text);
              if (n === badEpisodeAt) answer.episode = 99;
              resolve(JSON.stringify(answer));
            }, delayMs + (n % 5) * 40);
            signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
              },
              { once: true },
            );
          });
        }
        const n = ++stats[kind];
        return wait(kind === 'match' ? Math.round(delayMs / 2) : delayMs, signal).then(() => {
          if (kind === 'describe') {
            if (n === describeInvalidAt) return '{"subject": "Unfinished';
            return JSON.stringify(describeAnswer(text));
          }
          if (kind === 'match') {
            const a = matchAnswer ? matchAnswer(text, n) : defaultMatch(text);
            if (a === 'fail') throw new Error('The model could not answer.');
            if (a === 'invalid') return '{"same_task": ';
            return JSON.stringify({ same_task: !!a });
          }
          const t = taskFn ? taskFn(text, n) : taskAnswer(text);
          if (t === 'fail') throw new Error('The model could not answer.');
          return JSON.stringify(t);
        });
      },
      destroy() {},
    };
    if (clone) {
      session.clone = async () => {
        stats.clones++;
        return makeSession(system);
      };
    }
    return session;
  }

  return {
    stats,
    async availability() {
      return 'available';
    },
    async create(options = {}) {
      stats.creates++;
      const system = (options.initialPrompts || []).map((p) => p.content).join('\n');
      return makeSession(system);
    },
  };
}
