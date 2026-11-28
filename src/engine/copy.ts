import type { CTAConfig, Finding, Purpose } from './types';
import { mergeCTA } from './defaults';

const GENERIC = ['submit', 'ok', 'okay', 'click here', 'click', 'go', 'continue', 'next', 'learn more', 'get started', 'yes', 'no', 'send', 'enter', 'proceed', 'here', 'more', 'start'];

export const ACTION_VERBS = [
  'add', 'apply', 'book', 'browse', 'buy', 'cancel', 'claim', 'compare', 'complete', 'confirm', 'connect', 'contact', 'continue',
  'create', 'delete', 'discover', 'download', 'enable', 'explore', 'find', 'finish', 'get', 'go', 'install', 'join', 'launch', 'learn',
  'log', 'open', 'order', 'pay', 'place', 'read', 'register', 'remove', 'request', 'reserve', 'save', 'schedule', 'see', 'send', 'set',
  'shop', 'show', 'sign', 'start', 'submit', 'subscribe', 'talk', 'try', 'turn', 'unlock', 'upgrade', 'verify', 'view', 'watch', 'activate',
  'invite', 'review', 'checkout', 'proceed', 'choose', 'select', 'chat', 'call', 'transfer', 'open', 'renew', 'resume', 'build', 'import', 'upload',
];

/** Verbs that semantically fit each purpose (convention, informed by NN/g UI-copy guidance). */
export const PURPOSE_VERBS: Record<Purpose, string[]> = {
  purchase: ['buy', 'order', 'pay', 'place', 'checkout', 'add', 'complete', 'proceed'],
  lead: ['get', 'request', 'download', 'claim', 'send', 'book'],
  registration: ['register', 'create', 'sign', 'join'],
  subscription: ['subscribe', 'join', 'get', 'upgrade', 'start'],
  download: ['download', 'get', 'install', 'save'],
  booking: ['book', 'reserve', 'schedule', 'confirm'],
  contact: ['contact', 'talk', 'chat', 'call', 'send', 'request', 'book'],
  navigation: ['view', 'see', 'browse', 'explore', 'open', 'go', 'read'],
  discovery: ['explore', 'browse', 'discover', 'shop', 'see', 'view', 'compare', 'find'],
  trial: ['start', 'try', 'get'],
  activation: ['enable', 'turn', 'activate', 'set', 'connect', 'unlock', 'try'],
  onboarding: ['continue', 'set', 'finish', 'start', 'next', 'connect', 'import', 'invite'],
  account: ['create', 'open', 'sign', 'register', 'join'],
  confirmation: ['confirm', 'save', 'apply', 'place', 'complete', 'send', 'verify'],
  destructive: ['delete', 'remove', 'cancel', 'close', 'deactivate', 'erase', 'discard', 'leave'],
};

/** Alternative label templates per purpose. These are hypotheses to test, not proven winners. */
const ALTERNATIVES: Record<Purpose, { first: string[]; second: string[]; neutral: string[] }> = {
  purchase: { first: ['Buy now', 'Place my order', 'Pay securely'], second: ['Add to cart', 'Place your order', 'Proceed to checkout'], neutral: ['Add to cart', 'Place order', 'Checkout'] },
  lead: { first: ['Send me the guide', 'Get my free report', 'Book my demo'], second: ['Get the free guide', 'Request your demo', 'Download your report'], neutral: ['Get the guide', 'Request a demo', 'Download report'] },
  registration: { first: ['Create my account', 'Join for free'], second: ['Create your account', 'Register for free'], neutral: ['Create account', 'Register'] },
  subscription: { first: ['Subscribe me', 'Start my subscription'], second: ['Subscribe for €9/month', 'Get weekly updates'], neutral: ['Subscribe', 'Get updates'] },
  download: { first: ['Download my copy', 'Get my PDF'], second: ['Download the app', 'Download PDF (2 MB)'], neutral: ['Download', 'Download PDF'] },
  booking: { first: ['Book my table', 'Reserve my spot'], second: ['Book a time', 'Check availability'], neutral: ['Book now', 'Check availability'] },
  contact: { first: ['Message me back', 'Book my call'], second: ['Talk to sales', 'Chat with support'], neutral: ['Contact sales', 'Send message'] },
  navigation: { first: ['Show me pricing', 'See my options'], second: ['View pricing', 'See all plans'], neutral: ['View pricing', 'See all features'] },
  discovery: { first: ['Show me more', 'Find my size'], second: ['Explore the collection', 'Compare plans'], neutral: ['Browse collection', 'Compare models'] },
  trial: { first: ['Start my free trial', 'Try it free for 14 days'], second: ['Start your free trial', 'Try free for 14 days'], neutral: ['Start free trial', 'Try for free'] },
  activation: { first: ['Turn on my alerts', 'Connect my calendar'], second: ['Enable notifications', 'Connect your bank'], neutral: ['Enable feature', 'Turn on'] },
  onboarding: { first: ['Set up my profile', 'Continue to my workspace'], second: ['Invite your team', 'Import your data'], neutral: ['Continue', 'Finish setup'] },
  account: { first: ['Open my account', 'Create my account'], second: ['Open an account', 'Create your account'], neutral: ['Open account', 'Create account'] },
  confirmation: { first: ['Confirm my booking', 'Save my changes'], second: ['Confirm booking', 'Save changes'], neutral: ['Confirm', 'Save changes'] },
  destructive: { first: ['Delete my account', 'Remove this card'], second: ['Delete project', 'Cancel subscription'], neutral: ['Delete project', 'Remove item'] },
};

const SHAME_PATTERNS = [/i don'?t want/i, /i prefer (to )?(pay|miss|stay)/i, /i('| a)m not interested in (saving|being)/i, /i hate/i, /no,? i('| wi)ll (stay|pay|miss)/i, /(stay|remain) (uninformed|ignorant|broke)/i, /i like paying/i, /i don'?t care/i];
const URGENCY_WORDS = /\b(now|today|hurry|last chance|limited|only \d+|ends|expires|before it'?s gone|don'?t miss)\b/i;

export interface CopyAnalysis {
  words: number;
  chars: number;
  firstWord: string;
  startsWithVerb: boolean;
  generic: boolean;
  purposeFit: boolean;
  firstPerson: boolean;
  hasObject: boolean;
  allCaps: boolean;
  exclamations: number;
  urgencyDetected: boolean;
  confirmshaming: boolean;
  readability: number; // 0-100 heuristic
  alternatives: string[];
}

export function analyzeCopy(c: CTAConfig): CopyAnalysis {
  const label = c.copy.label.trim();
  const lower = label.toLowerCase().replace(/[^\p{L}\p{N}\s'%€$£]/gu, '').trim();
  const words = lower ? lower.split(/\s+/) : [];
  const firstWord = words[0] ?? '';
  const startsWithVerb = ACTION_VERBS.includes(firstWord);
  const generic = GENERIC.includes(lower);
  const purposeFit = words.some((w) => PURPOSE_VERBS[c.context.purpose].includes(w));
  const firstPerson = /\b(my|me|i)\b/i.test(label);
  const hasObject = words.length >= 2;
  const allCaps = label.length > 3 && label === label.toUpperCase() && /[A-Z]/.test(label);
  const exclamations = (label.match(/!/g) || []).length;
  const urgencyDetected = URGENCY_WORDS.test(label) || URGENCY_WORDS.test(c.copy.supporting) || !!c.copy.urgencyText;
  const confirmshaming = SHAME_PATTERNS.some((r) => r.test(c.copy.dismissLabel));
  const avgWordLen = words.length ? words.join('').length / words.length : 0;
  let readability = 100;
  if (words.length > 5) readability -= (words.length - 5) * 10;
  if (avgWordLen > 8) readability -= 15;
  if (allCaps || c.visual.textTransform === 'uppercase') readability -= 10;
  readability = Math.max(0, readability);
  const pool = ALTERNATIVES[c.context.purpose];
  const pick = c.copy.personalization === 'first-person' ? [...pool.first, ...pool.neutral] : c.copy.personalization === 'second-person' ? [...pool.second, ...pool.neutral] : [...pool.neutral, ...pool.second];
  const alternatives = Array.from(new Set(pick)).filter((a) => a.toLowerCase() !== label.toLowerCase()).slice(0, 4);
  return { words: words.length, chars: label.length, firstWord, startsWithVerb, generic, purposeFit, firstPerson, hasObject, allCaps, exclamations, urgencyDetected, confirmshaming, readability, alternatives };
}

export function copyFindings(c: CTAConfig): Finding[] {
  const a = analyzeCopy(c);
  const out: Finding[] = [];
  const relabel = (label: string) => (x: CTAConfig) => mergeCTA(x, { copy: { label } });
  const alt = a.alternatives[0];

  if (!c.copy.label.trim()) {
    out.push({ ruleId: 'copy.empty', category: 'copy', severity: 'critical', evidence: 'standard', title: 'Button has no visible label', detail: 'Icon-only CTAs rely on users recognising the icon; primary conversion actions should state the action in words.', suggestion: 'Add a short verb + object label.', deduction: 60, sources: ['nng-ui-copy', 'wcag-name-role'], fixLabel: alt ? `Use “${alt}”` : undefined, fix: alt ? relabel(alt) : undefined });
    return out;
  }
  if (a.generic) {
    out.push({ ruleId: 'copy.generic', category: 'copy', severity: 'high', evidence: 'research', title: `“${c.copy.label}” is generic`, detail: 'Generic labels lower information scent: users cannot predict what happens next. NN/g found vague "Get Started" CTAs send information-seekers into flows they did not expect.', suggestion: 'Name the outcome: a specific verb plus the thing the user gets.', deduction: 35, sources: ['nng-ui-copy', 'nng-get-started'], fixLabel: alt ? `Use “${alt}”` : undefined, fix: alt ? relabel(alt) : undefined });
  } else if (!a.startsWithVerb) {
    out.push({ ruleId: 'copy.verb', category: 'copy', severity: 'medium', evidence: 'research', title: 'Label does not start with an action verb', detail: 'Commands that initiate an action should lead with a verb that says what will happen.', suggestion: 'Lead with a verb (e.g. “Start…”, “Download…”, “Book…”).', deduction: 18, sources: ['nng-ui-copy', 'trustmary'], fixLabel: alt ? `Use “${alt}”` : undefined, fix: alt ? relabel(alt) : undefined });
  }
  if (!a.purposeFit && !a.generic) {
    out.push({ ruleId: 'copy.purpose', category: 'copy', severity: 'medium', evidence: 'convention', title: 'Verb does not match the CTA purpose', detail: `For a “${c.context.purpose}” action, users expect verbs like ${PURPOSE_VERBS[c.context.purpose].slice(0, 4).map((v) => `“${v}”`).join(', ')}.`, suggestion: 'Use a verb that matches the action users are committing to.', deduction: 15, sources: ['nng-ui-copy'], fixLabel: alt ? `Use “${alt}”` : undefined, fix: alt ? relabel(alt) : undefined });
  }
  if (c.context.purpose === 'destructive' && !a.hasObject) {
    out.push({ ruleId: 'copy.destructive-object', category: 'copy', severity: 'high', evidence: 'convention', title: 'Destructive label does not name what will be affected', detail: '“Delete” alone forces users to re-read context; naming the object (“Delete project”) prevents errors.', suggestion: 'Use verb + object for irreversible actions.', deduction: 20, sources: ['apple-hig-buttons', 'nng-ui-copy'], fixLabel: 'Use “Delete project”', fix: relabel('Delete project') });
  }
  if (a.words > 5 || a.chars > 32) {
    out.push({ ruleId: 'copy.length', category: 'copy', severity: 'medium', evidence: 'convention', title: `Label is long (${a.words} words, ${a.chars} chars)`, detail: 'Long labels are harder to scan, wrap on small screens and grow when localised (German and Finnish often run 30%+ longer).', suggestion: 'Aim for 2–4 words; move detail into supporting text.', deduction: 12, sources: ['nng-ui-copy'], fixLabel: alt ? `Use “${alt}”` : undefined, fix: alt ? relabel(alt) : undefined });
  }
  if (a.allCaps || c.visual.textTransform === 'uppercase') {
    out.push({ ruleId: 'copy.caps', category: 'copy', severity: 'low', evidence: 'convention', title: 'All-caps label', detail: 'Uppercase reduces word-shape cues and can read as shouting; some screen readers spell short all-caps words letter by letter.', suggestion: 'Use sentence case.', deduction: 6, sources: ['material-buttons'], fixLabel: 'Use sentence case', fix: (x) => mergeCTA(x, { visual: { textTransform: 'none' }, copy: { label: x.copy.label.charAt(0).toUpperCase() + x.copy.label.slice(1).toLowerCase() } }) });
  }
  if (a.exclamations > 0) {
    out.push({ ruleId: 'copy.exclaim', category: 'copy', severity: 'low', evidence: 'hypothesis', title: 'Exclamation mark in button', detail: 'Punctuation in buttons adds noise without information.', suggestion: 'Remove punctuation from the label.', deduction: 4, sources: [], fixLabel: 'Remove “!”', fix: (x) => mergeCTA(x, { copy: { label: x.copy.label.replace(/!/g, '').trim() } }) });
  }
  if (c.context.user.commitment === 'high' && !c.copy.supporting.trim() && !c.copy.valueProp.trim()) {
    out.push({ ruleId: 'copy.no-support', category: 'copy', severity: 'medium', evidence: 'hypothesis', title: 'High-commitment action has no supporting text', detail: 'When an action asks a lot (payment, personal data), clarifying microcopy near the CTA can reduce uncertainty. Test what reassurance your users actually need.', suggestion: 'Add one line of supporting text (price, what happens next, cancellation terms).', deduction: 10, sources: ['baymard-checkout'] });
  }
  return out;
}
