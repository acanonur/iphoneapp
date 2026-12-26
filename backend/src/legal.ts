/**
 * The pages a server for everybody shows to a browser: what Yaver is, who runs
 * it (imprint), what happens to the data of the people who use it (GDPR
 * Art. 13) and of the people it phones (Art. 14).
 *
 * What differs from server to server comes in as `LegalFacts`: who runs it,
 * where, and through which phone service it calls. What the software itself
 * does is written into the texts. When the software changes, change them, and
 * AS_OF with them.
 *
 * The pages are put together once, for all languages. The words are at the end
 * of this file, in each language under the same names, and the compiler
 * complains when one is missing: no language can lack what another one says.
 */

import type { Publisher } from './config.js';
import { isLanguage, type Language } from './types.js';

export interface LegalFacts {
  /** Null while the owner has not filled in name, address and e-mail. */
  publisher: Publisher | null;
  /** One line, printed as it is; null: not filled in. */
  hosting: string | null;
  phoneService: 'telnyx' | 'twilio' | 'retell' | 'simulated';
  /** Whether Claude is set up on this server. */
  letters: boolean;
  keepDays: number;
  /** For example ['+49', '+90']. */
  countries: string[];
  /** Local hours of the place called, or null when calls are not limited to hours. */
  callingHours: { from: number; to: number } | null;
  /** For how many days the hosting company keeps the server's log; null or missing: not filled in. */
  logDays?: number | null;
}

export type LegalPage = 'home' | 'privacy' | 'imprint' | 'called';

/** The day the texts were last changed. Every page shows it. */
const AS_OF = '2026-12-26';

const PAGES: LegalPage[] = ['called', 'privacy', 'imprint', 'home'];
const LANGUAGES: Language[] = ['de', 'en', 'tr'];

/**
 * Read on the companies' own pages on 25 December 2026, like everything the
 * texts say about them. On that day the official list of the EU-US Data Privacy
 * Framework named Telnyx LLC and Twilio Inc. as active, and neither Retell AI
 * nor Anthropic. A certification runs for a year: look again from time to time.
 */
const LINKS = {
  telnyx: {
    policy: 'https://telnyx.com/privacy-policy',
    contract: 'https://telnyx.com/legal/data-processing-addendum',
  },
  twilio: {
    policy: 'https://www.twilio.com/en-us/legal/privacy',
    contract: 'https://www.twilio.com/en-us/legal/data-protection-addendum',
    /** By the contract, these come next should the certification end; the clauses only after them. */
    rules: 'https://www.twilio.com/en-us/legal/binding-corporate-rules',
  },
  retell: {
    policy: 'https://www.retellai.com/legal/privacy-policy',
    // Shown only to those who sign it: https://click-agreements.retellai.com
    contract: null,
  },
  anthropic: {
    // Its general privacy policy leaves out what it does for business customers,
    // such as this server. The page that is about that has an address in each
    // language: claude.policyUrl.
    contract: 'https://www.anthropic.com/legal/data-processing-addendum',
  },
  /** Where the publisher's e-mails are, if the address says so. */
  google: 'https://policies.google.com/privacy',
  /** The help pages of the app are there. */
  github: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
  /** Companies certified under the EU-US Data Privacy Framework. */
  framework: 'https://www.dataprivacyframework.gov/list',
  /** The EU's decision about it, and its standard contractual clauses; the language follows. */
  frameworkDecision: 'https://eur-lex.europa.eu/eli/dec_impl/2023/1795/oj/',
  clauses: 'https://eur-lex.europa.eu/eli/dec_impl/2021/914/oj/',
  authoritiesGermany: 'https://www.bfdi.bund.de/DE/Service/Anschriften/Laender/Laender-node.html',
  authoritiesEu: 'https://www.edpb.europa.eu/about-edpb/our-members_',
  authorityTurkey: 'https://www.kvkk.gov.tr',
};

/** The language a browser asks for, of the three there are; for everybody else, English. */
export function browserLanguage(accepted: string | undefined): Language {
  const wishes = (accepted ?? '')
    .slice(0, 1_000)
    .toLowerCase()
    .split(',')
    .map((wish) => {
      const [tag = '', ...rest] = wish.split(';').map((part) => part.trim());
      const weight = rest.find((part) => part.startsWith('q='))?.slice(2);
      return { language: tag.split('-')[0], weight: weight === undefined ? 1 : Number(weight) || 0 };
    });
  // Sorting keeps the order of those that are wished for equally.
  wishes.sort((a, b) => b.weight - a.weight);
  for (const { language, weight } of wishes) {
    if (weight > 0 && isLanguage(language)) return language;
  }
  return 'en';
}

/** One page, complete, in one language. */
export function legalPage(page: LegalPage, language: Language, facts: LegalFacts): string {
  const build = { home, privacy, imprint, called }[page];
  const t = WORDS[language];
  const others = PAGES.filter(
    // The front page has that link at its top already.
    (other) => other !== page && !(page === 'home' && other === 'called'),
  );
  return unbroken(html`<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${page === 'home' ? 'Yaver' : `${t.pages[page]} – Yaver`}</title>
<style>${new Html(STYLE)}</style>
</head>
<body>
<header>
<div class="mark">Yaver<i></i></div>
<nav aria-label="${t.languages}">
<ul>
${LANGUAGES.map((other) =>
  other === language
    ? html`<li><span aria-current="true">${WORDS[other].self}</span></li>\n`
    : html`<li><a href="${address(page, other)}" lang="${other}" hreflang="${other}">${WORDS[other].self}</a></li>\n`,
)}</ul>
</nav>
</header>
<main>
${build(t, facts, language)}
</main>
<footer>
<nav aria-label="${t.morePages}">
<ul>
${others.map((other) => html`<li>${link(t.pages[other], address(other, language))}</li>\n`)}</ul>
</nav>
</footer>
</body>
</html>
`.code);
}

function address(page: LegalPage, language: Language): string {
  return page === 'home' ? `/?lang=${language}` : `/${page}/${language}`;
}

// MARK: The four pages

/** Whoever was called types the address they were told, so their link comes first. */
function home(t: Words, facts: LegalFacts, language: Language): Html {
  const w = t.home;
  return html`<a class="button" href="${address('called', language)}">${t.pages.called} →</a>
<p class="muted">${w.calledHint}</p>
${missingBox(t, facts)}
<h1>${t.pages.home}</h1>
${paragraphs(
  w.what,
  facts.letters && w.letters,
  facts.phoneService === 'simulated' && t.simulated,
  w.forUsers,
)}
${date(t)}`;
}

/**
 * German law asks for name and address (§ 18(1) MStV), and for an e-mail
 * address where a service is offered in the course of business (§ 5 DDG).
 */
function imprint(t: Words, facts: LegalFacts): Html {
  const { publisher } = facts;
  return html`<h1>${t.pages.imprint}</h1>
${date(t)}
${missingBox(t, facts)}
${
  publisher
    ? html`${paragraphs(t.imprint.who)}
${contact(publisher, publisher.more)}`
    : null
}`;
}

/** For the people who use the app (Art. 13 GDPR). */
function privacy(t: Words, facts: LegalFacts, language: Language): Html {
  const w = t.privacy;
  const { letters } = facts;
  const phone = facts.phoneService === 'simulated' ? null : t.phone[facts.phoneService];
  const claude = phone !== null || letters;
  const mail = email(t, facts);
  const days = t.days(facts.keepDays);

  return html`<h1>${t.pages.privacy}</h1>
${date(t)}
${missingBox(t, facts)}
${paragraphs(w.intro, w.ownServer)}
<div class="box">
<h2>${w.short.title}</h2>
${list(
  w.short.account,
  phone ? phone.short : t.simulated,
  letters && w.short.letters,
  claude && w.short.usa,
  phone?.sound,
  w.short.keep(days),
  w.short.noAds,
)}
</div>
${section(w.who.title, paragraphs(w.who.text), publisherBox(t, facts))}
${section(
  w.stored.title,
  list(
    w.stored.key,
    w.stored.details,
    w.stored.tasks,
    // Also where Claude is not set up (any more): what was sent once is there.
    w.stored.letters,
    w.stored.counts,
    w.stored.blocked,
    w.stored.log,
    w.stored.address,
  ),
)}
${section(
  w.iphone.title,
  list(w.iphone.photos, w.iphone.draft, w.iphone.translation, w.iphone.speech),
  paragraphs(
    w.iphone.notOurs,
    w.iphone.apple(link(w.iphone.policy, w.iphone.policyUrl)),
    w.iphone.crashes,
    w.iphone.help(link(w.iphone.githubPolicy, LINKS.github)),
  ),
)}
${section(
  w.purposes.title,
  list(w.purposes.service, w.purposes.health, w.purposes.protection),
  paragraphs(
    joined(' ', w.purposes.needed, letters && w.purposes.neededToWrite, w.purposes.voluntary),
    phone && w.purposes.check,
    t.noAutomaticDecision,
  ),
)}
${section(w.health.title, paragraphs(w.health.why, w.health.withdraw(mail)))}
${section(
  w.recipients.title,
  phone && phoneBlock(t, facts),
  claude &&
    claudeBlock(t, [
      phone && w.claude.check,
      phone && (facts.phoneService === 'retell' ? w.claude.report : w.claude.call),
      letters && w.claude.letters,
      !phone && w.claude.simulated,
    ]),
  hostingBlock(t, facts),
  phone && block(w.recipients.person, null, paragraphs(w.recipients.personHears)),
  block(w.recipients.others, null, paragraphs(w.recipients.nobody)),
)}
${claude && abroad(t, facts)}
${section(
  w.keep.title,
  list(
    w.keep.tasks(days),
    w.keep.account,
    w.keep.counts,
    w.keep.again,
    phone && t.deletedCall,
    logKept(t, facts),
    w.keep.copies,
    w.keep.blocked,
  ),
)}
${section(
  w.remove.title,
  paragraphs(
    w.remove.how,
    joined(' ', w.remove.rest, phone ? w.remove.elsewhere : letters && w.remove.atAnthropic),
    w.remove.app,
  ),
)}
${writing(t, facts)}
${section(
  w.rights.title,
  paragraphs(w.rights.intro),
  list(...w.rights.list),
  paragraphs(w.rights.how(mail)),
  objectionBox(t.objection, w.rights.object(mail)),
  paragraphs(complaint(t)),
)}
${turkishLaw(t, facts, t.turkishLaw.users)}
${section(w.others.title, paragraphs(w.others.text(link(t.pages.called, address('called', language)))))}
${section(w.adults.title, paragraphs(w.adults.text))}
${section(w.web.title, paragraphs(w.web.text))}
${section(w.changes.title, paragraphs(w.changes.text))}`;
}

/**
 * For the people who were phoned (Art. 14 GDPR). The right to object stands
 * first and by itself, as Art. 21(4) asks.
 */
function called(t: Words, facts: LegalFacts): Html {
  const w = t.called;
  const { letters, callingHours, countries } = facts;
  const phone = facts.phoneService === 'simulated' ? null : t.phone[facts.phoneService];
  const claude = phone !== null || letters;
  // Only in a conversation held on this server does Yaver put a number on the
  // list by itself, and name the right to object before the goodbye.
  const heard = facts.phoneService === 'telnyx' || facts.phoneService === 'twilio';
  const mail = email(t, facts);
  const days = t.days(facts.keepDays);

  return html`<h1>${t.pages.called}</h1>
${date(t)}
${missingBox(t, facts)}
${paragraphs(phone ? w.intro : w.introSimulated)}
${phone ? null : html`<div class="box">${paragraphs(t.simulated, w.butCalled(mail))}</div>`}
${objectionBox(t.objection, heard ? w.stop(mail) : w.stopInWriting(mail), w.object)}
${section(
  phone ? w.who.title : w.who.responsibleTitle,
  paragraphs(phone && w.who.text, w.who.responsible),
  publisherBox(t, facts),
)}
${
  phone &&
  section(
    w.when.title,
    list(
      w.when.asked,
      w.when.noAds,
      callingHours && w.when.hours(callingHours.from, callingHours.to),
      w.when.often,
      countries.length > 0 && w.when.countries(either(t, countries)),
    ),
    paragraphs(w.when.report(mail)),
  )
}
${
  phone &&
  section(
    w.start.title,
    paragraphs(
      joined(' ', w.start.text(phone.announced), heard && w.start.goodbye, w.start.end),
      w.start.noAnswer,
    ),
  )
}
${section(
  w.data.title,
  phone
    ? list(
        w.data.number,
        w.data.words,
        facts.phoneService === 'retell' && w.data.recording,
        w.data.times,
        w.data.report,
        w.data.log,
      )
    : paragraphs(w.data.simulated, w.data.logSimulated),
)}
${section(
  w.purpose.title,
  paragraphs(
    phone ? w.purpose.text : w.purpose.simulated,
    w.purpose.blocked,
    w.purpose.log,
    t.noAutomaticDecision,
  ),
)}
${section(
  w.recipients.title,
  phone
    ? block(w.recipients.user, null, paragraphs(w.recipients.userReads))
    : block(w.recipients.userSimulated, null, paragraphs(w.recipients.userKeeps)),
  phone && phoneBlock(t, facts),
  claude &&
    claudeBlock(t, [
      phone && (facts.phoneService === 'retell' ? w.claude.report : w.claude.call),
      !phone && w.claude.simulated,
    ]),
  hostingBlock(t, facts),
  block(t.privacy.recipients.others, null, paragraphs(w.recipients.nobody)),
)}
${claude && abroad(t, facts)}
${section(
  w.keep.title,
  list(
    phone ? w.keep.call(days) : w.keep.simulated(days),
    w.keep.notes(days),
    w.keep.again,
    phone && t.deletedCall,
    logKept(t, facts),
    w.keep.copies,
    w.keep.blocked(mail),
  ),
)}
${writing(t, facts)}
${section(w.rights.title, paragraphs(w.rights.text, w.rights.how(mail), complaint(t)))}
${turkishLaw(t, facts, t.turkishLaw.called)}`;
}

// MARK: Parts that more than one page has

function date(t: Words): Html {
  const day = new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' });
  return html`<p class="muted">${t.asOf(day.format(new Date(AS_OF)))}</p>`;
}

/** Says plainly that this server is not ready while nobody answers for it. */
function missingBox(t: Words, { publisher }: LegalFacts): Html | null {
  if (publisher) return null;
  return html`<div class="box">
<h2>${t.missing.title}</h2>
${paragraphs(t.missing.text)}
</div>`;
}

function email(t: Words, { publisher }: LegalFacts): Text {
  return publisher ? mailLink(publisher.email) : t.missing.email;
}

function mailLink(to: string): Html {
  // Nothing in the setting can become a second part of the link, such as a subject.
  return html`<a href="mailto:${encodeURIComponent(to).replaceAll('%40', '@')}">${to}</a>`;
}

/** Name, address and e-mail, one below the other. */
function contact({ name, address, email }: Publisher, more: string[] = []): Html {
  const lines = [name, ...address.split(','), mailLink(email), ...more]
    .map((line) => (line instanceof Html ? line : line.trim()))
    .filter(Boolean);
  return html`<address>${lines.map((line, i) => html`${i > 0 && new Html('<br>\n')}${line}`)}</address>`;
}

function publisherBox(t: Words, { publisher }: LegalFacts): Html {
  if (!publisher) return paragraphs(t.missing.details);
  return html`${contact(publisher)}
${paragraphs(publisher.privacyOfficer && t.officer(publisher.privacyOfficer))}`;
}

function objectionBox(title: string, ...texts: Text[]): Html {
  return html`<div class="box objection">
<h2>${title}</h2>
${paragraphs(...texts)}
</div>`;
}

function phoneBlock(t: Words, { phoneService }: LegalFacts): Html | null {
  if (phoneService === 'simulated') return null;
  const phone = t.phone[phoneService];
  return block(
    t.phoneTitle(phone.name),
    phone.company,
    list(...phone.does),
    paragraphs(t.more(link(phone.policy, LINKS[phoneService].policy))),
  );
}

function claudeBlock(t: Words, does: Maybe<Text>[]): Html {
  const { title, company, terms, policy, policyUrl } = t.claude;
  return block(
    title,
    company,
    list(...does, terms),
    paragraphs(t.more(link(policy, policyUrl))),
  );
}

function hostingBlock(t: Words, { hosting }: LegalFacts): Html {
  return block(t.hosting.title, hosting, paragraphs(t.hosting.does));
}

/** The server only writes its log out; how long that is kept is up to the hosting company. */
function logKept(t: Words, { logDays }: LegalFacts): string {
  return logDays ? t.log.kept(t.days(logDays)) : t.log.keptThere;
}

/** On what the transfer to the USA rests, and where to read it (Art. 13(1)(f), 14(1)(f)). */
function abroad(t: Words, facts: LegalFacts): Html {
  const w = t.abroad;
  const phone = facts.phoneService === 'simulated' ? null : facts.phoneService;
  const contract = phone && LINKS[phone].contract;
  return section(
    w.title,
    paragraphs(w.intro),
    list(
      phone === 'retell' && w.retell,
      (phone === 'telnyx' || phone === 'twilio') &&
        joined(
          ' ',
          w.certified(
            t.phone[phone].certified,
            link(w.list, LINKS.framework),
            link(w.decision, LINKS.frameworkDecision + t.eurLex),
          ),
          phone === 'twilio'
            ? w.otherwiseRules(link(w.text, LINKS.twilio.rules))
            : w.otherwiseClauses(t.phone[phone].name),
        ),
      w.anthropic,
    ),
    paragraphs(
      w.clauses(link(w.text, LINKS.clauses + t.eurLex)),
      w.contracts(
        joined(
          ', ',
          contract && link(t.phone[phone].name, contract),
          link('Anthropic', LINKS.anthropic.contract),
        ),
      ),
      w.copy(email(t, facts)),
    ),
  );
}

function complaint(t: Words): Html {
  return t.complaint(
    link(t.germany, LINKS.authoritiesGermany),
    link(t.europe, LINKS.authoritiesEu + (t.locale === 'de-DE' ? 'de' : 'en')),
  );
}

/** What becomes of an e-mail: these pages ask people again and again to write one. */
function writing(t: Words, { publisher }: LegalFacts): Html {
  const { title, use, kept, google, policy } = t.writing;
  const atGoogle = /@(gmail|googlemail)\.com$/i.test(publisher?.email.trim() ?? '');
  return section(title, paragraphs(use, kept, atGoogle && google(link(policy, LINKS.google))));
}

/**
 * Only where people in Türkiye can be called, or call from. The law there
 * wants its own reasons named, and how the data was collected (Art. 10 KVKK).
 */
function turkishLaw(t: Words, facts: LegalFacts, basis: string): Html | null {
  if (!facts.countries.includes('+90')) return null;
  const { title, rights, how } = t.turkishLaw;
  return section(
    title,
    paragraphs(basis, rights, how(email(t, facts), link('kvkk.gov.tr', LINKS.authorityTurkey))),
  );
}

/** "+49 or +90". */
function either(t: Words, values: string[]): string {
  return new Intl.ListFormat(t.locale, { type: 'disjunction' }).format(values);
}

// MARK: HTML

/** A piece of a page that is HTML already. Whatever else goes into `html` is escaped. */
class Html {
  constructor(readonly code: string) {}
}

type Text = string | Html;
/** What a condition in front of a text may leave behind; it is left out. */
type Maybe<T> = T | null | undefined | false | '';

function html(pieces: TemplateStringsArray, ...values: (Maybe<Text> | Html[])[]): Html {
  const code = (value: Maybe<Text> | Html[]): string => {
    if (!value) return '';
    if (Array.isArray(value)) return value.map(code).join('');
    return value instanceof Html ? value.code : escaped(value);
  };
  return new Html(pieces.map((piece, i) => piece + code(values[i])).join(''));
}

function escaped(text: string): string {
  const names: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, (character) => names[character] ?? character);
}

function link(text: Text, url: string): Html {
  return html`<a href="${url}">${text}</a>`;
}

/** Links with a comma between them, or sentences with a space. */
function joined(between: string, ...pieces: Maybe<Text>[]): Html {
  return html`${pieces.filter(Boolean).map((piece, i) => html`${i > 0 && between}${piece}`)}`;
}

function paragraphs(...texts: Maybe<Text>[]): Html {
  return html`${texts.filter(Boolean).map((text) => html`<p>${text}</p>\n`)}`;
}

function list(...items: Maybe<Text>[]): Html {
  return html`<ul>
${items.filter(Boolean).map((item) => html`<li>${item}</li>\n`)}</ul>`;
}

function section(title: string, ...parts: Maybe<Html>[]): Html {
  return html`<section>
<h2>${title}</h2>
${parts.map((part) => html`${part}`)}
</section>`;
}

/** Keeps "Art. 6" and "30 Tagen" from being torn apart at the end of a line; no line starts with an arrow. */
function unbroken(code: string): string {
  return code
    .replace(/\b(Art\.|Abs\.|lit\.|Nr\.|No\.|md\.|Artikel|Article) (?=[\da-z])/g, '$1\u00a0')
    .replace(/(\d) (?=(Tage?n?|Stunden|Uhr|Jahre|gün|saat|yaşında)\b)/g, '$1\u00a0')
    .replace(/ →/g, '\u00a0→');
}

/** One of those who get data: who that is, and what for. */
function block(title: string, company: string | null, ...parts: Html[]): Html {
  return html`<h3>${title}</h3>
${company && html`<p class="muted">${company}</p>\n`}${parts}`;
}

/** The look of the pages in pairing.ts, wider, for more text. */
const STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #f3f2f2; color: #201e1d;
    font: 400 17px/1.5 -apple-system, "Helvetica Neue", Arial, sans-serif;
    -webkit-text-size-adjust: 100%; overflow-wrap: break-word;
  }
  header, main, footer { max-width: 640px; margin: 0 auto; padding: 0 20px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 10px 24px; padding-top: 28px; }
  .mark { display: flex; align-items: flex-end; gap: 5px; font-weight: 800; font-size: 30px; line-height: 1; letter-spacing: -0.02em; }
  .mark i { display: block; width: 8px; height: 8px; background: #ec3013; margin-bottom: 3px; }
  nav ul { display: flex; flex-wrap: wrap; gap: 0 20px; list-style: none; margin: 0; padding: 0; }
  nav li { margin: 0; }
  nav a, nav span { display: inline-block; padding: 6px 0; font-size: 16px; }
  nav span { font-weight: 800; }
  main::before, footer::before { content: ""; display: block; border-top: 2px solid #201e1d; margin: 16px 0 24px; }
  footer { padding-bottom: 40px; }
  footer::before { margin: 36px 0 12px; }
  h1 { font-size: clamp(26px, 8.2vw, 34px); line-height: 1.08; letter-spacing: -0.02em; margin: 0 0 12px; font-weight: 800; }
  h2 { font-size: 22px; line-height: 1.2; letter-spacing: -0.01em; margin: 34px 0 10px; font-weight: 800; }
  h3 { font-size: 18px; line-height: 1.25; margin: 24px 0 4px; font-weight: 800; }
  p { margin: 0 0 14px; }
  ul { margin: 0 0 14px; padding: 0 0 0 20px; }
  li { margin: 0 0 8px; }
  a { color: inherit; text-decoration: underline; text-decoration-color: #ec3013; text-decoration-thickness: 2px; text-underline-offset: 3px; }
  address { font-style: normal; border-left: 2px solid #201e1d; padding: 2px 0 2px 14px; margin: 0 0 14px; }
  .muted { color: rgba(32, 30, 29, 0.7); font-size: 15px; }
  a.button { display: block; margin: 0 0 12px; padding: 18px 20px; background: #ec3013; color: #f3f2f2; font-weight: 800; font-size: 20px; line-height: 1.2; text-decoration: none; }
  a.button + .muted { margin-bottom: 34px; }
  .box { border: 1px solid rgba(32, 30, 29, 0.4); background: #eae9e9; padding: 14px 16px 2px; margin: 0 0 18px; }
  .box h2 { margin-top: 0; }
  .objection { border: 2px solid #ec3013; }
`;

// MARK: The words

/** What English has, the other languages must have. */
type Words = typeof EN;

const EN = {
  locale: 'en-GB',
  /** The language as EUR-Lex writes it at the end of an address. */
  eurLex: 'eng',
  self: 'English',
  languages: 'Language',
  morePages: 'More pages',
  asOf: (day: string) => `As of: ${day}`,
  days: (count: number) => (count === 1 ? 'one day' : `${count} days`),

  pages: {
    home: 'What is Yaver?',
    called: 'Were you called by Yaver?',
    privacy: 'Privacy policy',
    imprint: 'Imprint',
  },

  missing: {
    title: 'Not yet meant for other people',
    text: 'The name, postal address and e-mail address of the person who runs this server are still missing here. Until they are filled in, this server is not meant for other people.',
    details: '[Name, postal address and e-mail address are still missing.]',
    email: '[e-mail address still missing]',
  },

  simulated:
    'At the moment, calls are only simulated on this server: no phone rings, and nobody is called.',

  home: {
    calledHint:
      'Who called you and why, what happens to what was said, and how to make sure that your number is not called again.',
    what: 'Yaver is an AI secretary, an app for the iPhone. It makes phone calls for the people who use it, in German, Turkish or English – for example to a doctor, an office, a shop or a landlord. They can read the conversation as text while it goes on, with a translation, and get a short report afterwards.',
    letters: 'Yaver also explains letters, and writes letters, messages and answers for forms.',
    forUsers:
      'This is the server of the app. If you use Yaver, there is nothing to do here: open the app on your iPhone.',
  },

  imprint: {
    who: 'Responsible for the app Yaver, for this server and for these pages:',
  },

  officer: (line: string) => `Data protection officer: ${line}`,

  /** The heading of the box that Art. 21(4) GDPR asks for. */
  objection: 'Your right to object',

  noAutomaticDecision:
    'No decision that has legal effect for you, or affects you in a similarly serious way, is made automatically (Art. 22 GDPR).',

  log: {
    kept: (days: string) => `Entries in the server’s log are deleted after ${days}.`,
    keptThere: 'Entries in the server’s log stay for as long as the hosting company keeps logs.',
  },
  deletedCall:
    'When a call is deleted, the server keeps the phone service’s reference number for it for about a month, so that the call is not stored a second time.',

  phoneTitle: (name: string) => `The phone service: ${name}`,
  more: (policy: Text) => html`More about this, and about how long data is kept there: ${policy}.`,

  phone: {
    telnyx: {
      name: 'Telnyx',
      company: 'Telnyx LLC, Austin, Texas, USA',
      certified: 'Telnyx LLC',
      policy: 'Telnyx’s privacy policy',
      /** Said on the phone, word for word: TRANSCRIBED and RECORDED in prompt.ts. */
      announced: 'This conversation is being transcribed automatically.',
      short:
        'For a phone call, the phone service Telnyx and Claude, the AI of Anthropic, get the data they need.',
      sound: 'Yaver makes and keeps no sound recording.',
      does: [
        'Telnyx connects the call over the public telephone network. It gets the number that is called and hears the conversation while it goes on. It turns what is said into text for Yaver’s server, and the text that Yaver is to say into speech. It does this on the publisher’s behalf (Art. 28 GDPR).',
        'For speech, Telnyx uses further services: at present Deepgram and Google (speech to text) and Microsoft (the voice).',
        'Yaver makes and keeps no sound recording. Telnyx may record samples of calls to check them for fraud and misuse. By its terms, this is normally limited to what Yaver says.',
        'Telnyx keeps connection data (numbers, time, duration) for billing. Its contract also allows it to use this data on its own responsibility: against fraud and misuse, to meet its legal duties and to improve its services. It may use what is said to improve its services only after removing what shows who it is about.',
      ],
    },
    twilio: {
      name: 'Twilio',
      company:
        'Twilio Ireland Limited, Dublin, Ireland, and Twilio Inc., San Francisco, California, USA',
      certified: 'Twilio Inc.',
      policy: 'Twilio’s privacy notice',
      announced: 'This conversation is being transcribed automatically.',
      short:
        'For a phone call, the phone service Twilio and Claude, the AI of Anthropic, get the data they need.',
      sound: 'Yaver makes and keeps no sound recording.',
      does: [
        'Twilio connects the call over the public telephone network. It gets the number that is called and hears the conversation while it goes on. It turns what is said into text for Yaver’s server, and the text that Yaver is to say into speech. It does this on the publisher’s behalf (Art. 28 GDPR).',
        'For speech, Twilio uses further services: at present Deepgram (speech to text) and ElevenLabs (the voice).',
        'Yaver makes and keeps no sound recording. By default, Twilio does not store the text of these calls.',
        'Twilio keeps connection data (numbers, time, duration) for billing. Its contract also allows it to use this data and, as far as necessary, what is said on its own responsibility: for security, against fraud and misuse, to meet its legal duties, for its business planning and to improve its services.',
      ],
    },
    retell: {
      name: 'Retell AI',
      company: 'Retell AI, Inc., Redwood City, California, USA',
      certified: 'Retell AI, Inc.',
      policy: 'Retell’s privacy policy',
      announced: 'This call is being recorded.',
      short:
        'For a phone call, the phone service Retell AI and Claude, the AI of Anthropic, get the data they need.',
      sound:
        'Retell AI records the sound of every call. Right after the call, Yaver’s server has the recording deleted there.',
      does: [
        'Retell connects the call over the public telephone network and leads the conversation itself, with a language model of its own choice. For this it gets the number that is called, the request and the name of the person Yaver calls for.',
        'Retell hears the conversation, writes it down and records the sound. The person who is called is told so at the start.',
        'Right after the call, Yaver’s server has the call and its recording deleted at Retell. Retell says that some basic details about the call stay there.',
        'Retell also says that it may record or monitor calls for its own purposes: to check quality, for safety and security, and to improve its services.',
        'Retell’s terms allow it to use call data to improve its services and AI models, after removing what identifies people and combining the data with other data.',
      ],
    },
  },

  claude: {
    title: 'Claude, the AI of Anthropic',
    company:
      'Anthropic Ireland, Limited, Dublin, Ireland, and Anthropic, PBC, San Francisco, California, USA',
    terms:
      'Anthropic processes this data on the publisher’s behalf (Art. 28 GDPR) and may not train its AI models on it. It normally deletes it within 30 days. It may keep it longer where the law requires it or to act against breaches of its usage policy: if its systems flag it as a breach, the text stays for up to two years, and the rating those systems gave it for up to seven years.',
    policy: 'Anthropic’s page for business customers',
    policyUrl:
      'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data',
  },

  hosting: {
    title: 'The hosting company',
    does: 'The server runs at a hosting company. It stores the server’s data on the publisher’s behalf (Art. 28 GDPR).',
  },

  abroad: {
    title: 'Processing in the USA',
    intro:
      'Data may be sent from the EU to the USA only under certain conditions. Here they are met as follows:',
    certified: (company: string, official: Text, decision: Text) =>
      html`${company} is certified under the EU-US Data Privacy Framework (${official}). The EU Commission has found that data is adequately protected at certified companies (${decision}).`,
    list: 'official list',
    decision: 'adequacy decision',
    otherwiseClauses: (name: string) =>
      `In case the certification ends, ${name}’s contract also contains the EU Standard Contractual Clauses.`,
    otherwiseRules: (text: Text) =>
      html`If the certification ends, Twilio’s Binding Corporate Rules apply instead: data protection rules for its whole group of companies (Art. 47 GDPR, ${text}). Where they do not apply, Twilio’s contract contains the EU Standard Contractual Clauses.`,
    retell:
      'Retell AI’s data processing agreement contains the EU Standard Contractual Clauses.',
    anthropic:
      'Anthropic stores the data in the USA and may also process it in other countries. For this, its contract contains the EU Standard Contractual Clauses.',
    clauses: (text: Text) =>
      html`The EU Standard Contractual Clauses are contract terms that the EU Commission has adopted for sending data to countries outside the EU (${text}).`,
    text: 'full text',
    /** One company or two. */
    contracts: (contracts: Text) => html`You can read the contract terms on the web: ${contracts}.`,
    copy: (mail: Text) => html`You can also ask for a copy: ${mail}.`,
  },

  complaint: (germany: Text, europe: Text) =>
    html`You can also complain to a data protection authority (Art. 77 GDPR), for example where you live or work, or where the publisher is based. Addresses: ${germany}, ${europe}.`,
  germany: 'Germany',
  europe: 'all countries of the EU',

  writing: {
    title: 'If you write to the publisher',
    use: 'Your e-mail is used only to answer you and to do what you ask. If you make use of one of your data protection rights, the legal basis is Art. 6(1)(c) GDPR: the law obliges the publisher to answer. For questions about using the app it is Art. 6(1)(b), and for everything else Art. 6(1)(f): the legitimate interest in answering you.',
    kept: 'The e-mail is stored at the publisher’s e-mail provider and deleted within 12 months at the latest, unless the law requires it to be kept longer.',
    google: (policy: Text) =>
      html`The e-mail provider is Google (Gmail). Google may also process e-mails in the USA; it says that it is certified under the EU-US Data Privacy Framework (${policy}).`,
    policy: 'Google’s privacy policy',
  },

  turkishLaw: {
    title: 'If Turkish data protection law applies to you',
    users:
      'Your data is collected electronically, through the app. The legal reasons under the Turkish Personal Data Protection Law (KVKK, Law No. 6698) are the performance of the contract (Article 5(2)(c)), the publisher’s legitimate interest (Article 5(2)(f)) and, for details about your health, your explicit consent (Article 6(3)(a)).',
    called:
      'Your data is collected electronically: from what the person who asked for the call writes in the app, and from the phone conversation. The legal reason under the Turkish Personal Data Protection Law (KVKK, Law No. 6698) is the legitimate interest of the publisher, as the data controller, in offering this service (Article 5(2)(f)).',
    rights:
      'You also have the rights in Article 11 of this law. Among other things, you can learn whether and for what purpose your data is processed and to whom it is passed on, in Türkiye or abroad; have it corrected or deleted, and have those who received it told; object if an analysis made only by automatic systems leads to a result against you; and claim compensation if unlawful processing has caused you damage.',
    how: (mail: Text, authority: Text) =>
      html`First write to ${mail}. You must get an answer within 30 days (Article 13). If your request is refused, if the answer is not enough for you or if it does not come in time, you can complain to the Turkish data protection authority (${authority}): within 30 days of learning the answer, and in any case within 60 days of your request (Article 14).`,
  },

  privacy: {
    intro:
      'This page says what happens to your data when you use the app Yaver with this server. The publisher of the app runs the server for all its users.',
    ownServer:
      'If you run a Yaver server of your own and your app is connected to it, this page does not apply.',

    short: {
      title: 'In short',
      account:
        'You need no account. Yaver does not ask for an e-mail address, a password or your own phone number.',
      letters: 'For letters, messages and forms, Claude, the AI of Anthropic, gets the text.',
      usa: 'For this, data is processed in the USA.',
      keep: (days: string) =>
        `Finished tasks are deleted after ${days}. In the app you can delete your data yourself at any time.`,
      noAds: 'There is no advertising and no tracking, and no data is sold.',
    },

    who: {
      title: 'Who is responsible?',
      text: 'The publisher of Yaver is responsible for your data – the “controller” in the words of the EU’s General Data Protection Regulation (GDPR):',
    },

    stored: {
      title: 'What the server stores about you',
      key: html`<strong>The key of your iPhone.</strong> When you use the app for the first time, the server gives your iPhone a random key. It keeps only a digital fingerprint of it (SHA-256), from which the key cannot be worked out, together with a random user number, the day it was created and the day it was last used.`,
      details: html`<strong>Your details.</strong> The name you enter (Yaver says it at the start of every call), the language of your reports and the language your calls are usually in.`,
      tasks: html`<strong>Your tasks.</strong> What you asked for, the number to call, the language, the name used, the status, the times and the duration, what was said on the call as text, and the report: a summary, what you still have to do and by when. Your reminders and follow-ups as well.`,
      letters: html`<strong>Letters and documents.</strong> The text that you typed, pasted or scanned, and the letters, messages and form answers that were written for you.`,
      counts: html`<strong>Counts.</strong> How many calls, attempted calls and letters there were today and this month. This keeps costs and misuse within limits.`,
      blocked: html`<strong>Blocked numbers.</strong> A list of phone numbers that must not be called again, each with the date it was added.`,
      log: html`<strong>The server’s log.</strong> It shows a short random user number, phone numbers with only the first three and the last two characters, how long something took and which errors there were. It contains no names, no requests and no conversations.`,
      address: html`<strong>Your IP address.</strong> This is the address of your internet connection. The server looks at it when your iPhone gets its key and each time you ask for a call or for something to be written. It keeps it in memory for at most 24 hours, only so that nobody can fetch keys or order calls and letters in bulk. Yaver does not store it permanently and does not write it in any log. The hosting company processes IP addresses to run the connection.`,
    },

    iphone: {
      title: 'What stays on your iPhone, and what Apple gets',
      photos:
        'Photos of letters: the app reads the text on the iPhone and never sends the photo. Only the text goes to Yaver’s server, and only when you send the task.',
      draft:
        'The text you have typed, pasted or scanned but not sent yet stays on the iPhone, so that you can go on later. It is deleted as soon as you have sent it and it has arrived, or with “Delete all my data”.',
      translation: 'Translations of a conversation are made on the iPhone.',
      speech:
        'The live translator: if your iPhone can recognise the language itself, the sound stays on the iPhone. If it cannot, iOS sends the sound to Apple, and the translator tells you so.',
      notOurs: 'Neither the translations nor the sound pass through Yaver’s server.',
      apple: (policy: Text) =>
        html`You get the app from Apple’s App Store. What Apple does with data is in ${policy}.`,
      policy: 'Apple’s privacy policy',
      policyUrl: 'https://www.apple.com/legal/privacy/en-ww/',
      crashes:
        'Apple passes crash reports and statistics about the app to the publisher only if you allow it on your iPhone (Settings → Privacy & Security → Analytics & Improvements → Share With App Developers), and only in a form that does not identify you. If you try out a test version through TestFlight, the publisher always gets crash reports, with your iPhone model and the feedback you send – and with your name and e-mail address if you were invited by e-mail. This helps to find and fix errors (Art. 6(1)(f) GDPR).',
      help: (policy: Text) =>
        html`“Help and contact” and “Report a problem with this result” in the app open pages of GitHub, Inc. (USA) in your browser. GitHub then processes your IP address (${policy}).`,
      githubPolicy: 'GitHub’s privacy statement',
    },

    purposes: {
      title: 'What for, and on what legal basis?',
      service:
        'To do what you ask Yaver to do: Art. 6(1)(b) GDPR (performance of a contract).',
      health:
        'If what you send to Yaver says something about your health: your explicit consent, Art. 9(2)(a) GDPR. More about this in the next section.',
      protection:
        'For the limits on calls and letters, the protection against misuse, the server’s log and the list of blocked numbers: Art. 6(1)(f) GDPR. The legitimate interest is that the service is not misused, stays affordable and bothers nobody who does not want to be called.',
      needed:
        'For a call, Yaver needs your name, the number to call and what the call is about. Without them it cannot make the call.',
      neededToWrite:
        'For letters, messages and forms, it needs the text or what is to be written.',
      voluntary:
        'You do not have to give these details or your permission; but then Yaver cannot do what you ask.',
      check:
        'Before a call, Claude checks whether Yaver may make it: no emergencies, no harassment, no advertising. That only decides whether Yaver makes this call.',
    },

    health: {
      title: 'Health details and your permission',
      why: 'A request often says something about your health, for example when you need an appointment with a doctor. The law protects such details specially. That is why the app asks for your permission before it sends a request of yours for the first time (“Your data and AI services”). With this permission you expressly consent to details about your health being processed as well.',
      withdraw: (mail: Text) =>
        html`You can withdraw your permission in the app at any time: Settings → Your data → “Withdraw permission”. That applies from then on; what was done before stays lawful (Art. 7(3) GDPR). What is stored already you can delete yourself at once, as described below; or write to ${mail}, and the publisher deletes it (Art. 17(1)(b) GDPR).`,
    },

    recipients: {
      title: 'Who gets what?',
      person: 'The person who is called',
      personHears:
        'They hear your name and what the call is about. They see Yaver’s number, never yours.',
      others: 'Nobody else',
      nobody:
        'Yaver gives your data to nobody but those named on this page, unless the law obliges the publisher to. There is no advertising, no tracking and no analytics, and no data is sold.',
    },

    claude: {
      check:
        'Before a call, Claude gets your request and your name and checks whether Yaver may make this call.',
      call: 'During the call it also gets the text of the conversation as it goes on, because it decides what Yaver says. Afterwards it writes your report.',
      report:
        'After the call it gets the text of the conversation and writes your report. It takes no part in the conversation itself.',
      simulated:
        'Claude can also write the report on a simulated call. For this it gets your request, your name and the text of the example conversation.',
      letters:
        'When you want a letter or document explained, or a letter, message or form answer written, Claude gets the text, what you asked for and your name (for the signature). Letters often contain private details, for example about your health, your money or your residence permit. Before you send one, decide whether you are fine with Anthropic processing it.',
    },

    keep: {
      title: 'How long is the data stored?',
      tasks: (days: string) =>
        `Finished tasks, with the conversation and the report, are deleted automatically after ${days}. For a reminder that you set for a certain day, this time counts from that day. Whatever else you put on your list stays until you delete it, but at most a year.`,
      account:
        'Your user number, your name and your settings are deleted when you have not used the app for a year.',
      counts: 'Your counts are deleted when the day or the month they belong to is over.',
      again:
        'For 24 hours after a call, the server keeps the number in its memory together with your user number, even if you delete the call. That is how it makes sure that nobody is called again and again.',
      copies: 'From backup copies, deleted data disappears after 8 days at most.',
      blocked:
        'The list of blocked numbers stays as long as the service exists. That is what it is for.',
    },

    remove: {
      title: 'Deleting your data yourself',
      how: 'In the app you can delete one task (“Delete this task”) or everything at once: Settings → Your data → “Delete all my data”.',
      rest: 'After that, the server still has the random user number with the days it was created and last used, the fingerprint of the key and the counts for today and this month, until the month is over. Otherwise deleting would be a way around the monthly limit. If you open the app again after that, the user number and the fingerprint stay for as long as you use it. For the number in memory, the server’s log and the backup copies, the times above apply.',
      elsewhere:
        'The phone service and Anthropic delete what they have stored themselves according to their own time limits.',
      atAnthropic:
        'Anthropic deletes what it has stored itself according to its own time limits.',
      app: 'If you only remove the app from your iPhone, your data stays on the server until the times above are over. So delete it in the app first.',
    },

    rights: {
      title: 'Your rights',
      intro: 'You have the right',
      list: [
        'to know what is stored about you, and to get a copy of it (Art. 15 GDPR);',
        'to have wrong details corrected (Art. 16);',
        'to have your data deleted (Art. 17);',
        'to have the processing of your data restricted (Art. 18);',
        'to get your data in a common, machine-readable format, or have it passed on to somebody else (data portability, Art. 20);',
        'to withdraw your consent (in the app: “permission”) at any time, for the future (Art. 7(3)).',
      ],
      how: (mail: Text) =>
        html`Much of this you can do in the app yourself. For everything else, write to ${mail}. As there is no account, please give your user number, so that your data can be found. The app shows it under Settings → Your data.`,
      object: (mail: Text) =>
        html`You can object at any time, on grounds relating to your particular situation, to any processing of your data that rests on Art. 6(1)(f) GDPR (Art. 21 GDPR). This concerns the limits, the protection against misuse, the server’s log, the list of blocked numbers and these web pages. Write to ${mail}.`,
    },

    others: {
      title: 'The people Yaver calls for you',
      text: (page: Text) => html`They have rights too. What applies to them is on the page “${page}”.`,
    },
    adults: {
      title: 'Adults only',
      text: 'Yaver is for adults only: you must be at least 18 years old.',
    },
    web: {
      title: 'These web pages',
      text: 'These pages set no cookies, run no program code and load nothing from other servers. The hosting company processes your IP address, because otherwise the page could not be sent to your device. The legal basis is Art. 6(1)(f) GDPR: the legitimate interest is to be able to show you these pages.',
    },
    changes: {
      title: 'Changes',
      text: 'When Yaver changes what it does with data, this page is updated and the date at the top changes.',
    },
  },

  called: {
    intro:
      'Yaver is an AI assistant: an app that makes phone calls for people who do not speak the local language well. If Yaver called you, somebody who uses the app had asked for exactly this call, for example to arrange an appointment with you. This page says who is responsible, what happens to your data and how you prevent further calls.',
    introSimulated:
      'Yaver is an AI assistant: an app that makes phone calls for people who do not speak the local language well. This page says who is responsible, what happens to your data and what you can do.',
    butCalled: (mail: Text) =>
      html`Did you get a call all the same that said it was from Yaver? Please report it to ${mail}, with the day and the time.`,

    stop: (mail: Text) =>
      html`<strong>You do not want any more calls like this?</strong> Say so during the call: Yaver then ends it and puts your number on the list of blocked numbers. Or write to ${mail} and give your number. After that, nobody who uses this server can have your number called again. You do not have to give a reason.`,
    stopInWriting: (mail: Text) =>
      html`<strong>You do not want to be called by Yaver?</strong> Write to ${mail} and give your number. It then goes on the list of blocked numbers, and nobody who uses this server can have it called. You do not have to give a reason.`,
    object:
      'You can object to any other processing of your data too, at any time, on grounds relating to your particular situation (Art. 21 of the EU’s General Data Protection Regulation, GDPR). Write to the same address.',

    who: {
      title: 'Who called you?',
      text: 'Yaver, an AI, on behalf of a person who uses the app. Yaver says that person’s name at the start of the call. The number you saw belongs to Yaver, not to that person.',
      responsibleTitle: 'Who is responsible?',
      responsible: 'The publisher of Yaver is responsible for what Yaver does, and for your data:',
    },

    when: {
      title: 'When does Yaver call?',
      asked: 'Only when somebody who uses the app asks for this one call. It never calls by itself.',
      noAds: 'Never for advertising.',
      hours: (from: number, to: number) =>
        `Only between ${from}:00 and ${to}:00, by the time in the country the number belongs to.`,
      often: 'How often one number can be called in a day is limited, all users taken together.',
      countries: (codes: string) => `Only numbers that start with ${codes}.`,
      report: (mail: Text) =>
        html`Did a call from Yaver sound like advertising or fraud? Please report it to ${mail}, with the day and the time.`,
    },

    start: {
      title: 'What you hear on the phone',
      text: (announced: string) =>
        `Yaver first says that an AI is speaking and for whom it is calling. Then comes the sentence: “${announced}”`,
      goodbye:
        'Before it says goodbye, Yaver tells you about your right to object, and gives the web address where you can read more.',
      end: 'You can end the call at any time without giving a reason.',
      noAnswer: 'You cannot call Yaver back: nobody answers at the number it calls from.',
    },

    data: {
      title: 'Which data is this about?',
      number:
        'Your phone number. It comes from the person who asked for the call, and so does everything they wrote about the matter.',
      words: 'What you say on the call, as text, and your name if you say it.',
      /** Only where the phone service makes one. */
      recording:
        'A sound recording of the call. The phone service makes it, and Yaver’s server has it deleted there right after the call.',
      times: 'The date, the time and the duration of the call.',
      report: 'The report that is written from this for the person who asked for the call.',
      log: 'In the server’s log: the first three and the last two characters of your number, with the time and the duration of the call.',
      simulated:
        'If somebody who uses the app enters your phone number or writes something about you, it is stored with their task, even though no phone rings. These details come from this person.',
      logSimulated:
        'The server’s log then shows the first three and the last two characters of your number.',
    },

    purpose: {
      title: 'What for, and on what legal basis?',
      text: 'To settle the matter of the person who asked for the call, and to tell them what came of it. The legal basis is Art. 6(1)(f) GDPR: the legitimate interest of this person in having the matter settled, and of the publisher in offering this service.',
      simulated:
        'To do what a person who uses the app asks for – at the moment only as a simulation. The legal basis is Art. 6(1)(f) GDPR: the legitimate interest of this person in having it done, and of the publisher in offering this service.',
      blocked:
        'If your number is on the list of blocked numbers, it stays there with the date it was added, so that nobody can have it called. This rests on Art. 6(1)(f) GDPR too: the legitimate interest is that nobody is called who does not want to be.',
      log: 'The server’s log helps to find faults and misuse. This rests on Art. 6(1)(f) GDPR too: the legitimate interest is that the service works and is not misused.',
    },

    recipients: {
      title: 'Who gets this data?',
      user: 'The person who asked for the call',
      userReads: 'They can read the conversation as text and get the report.',
      userSimulated: 'The person who uses the app',
      userKeeps: 'They see what they wrote themselves and the report on the simulated call.',
      nobody:
        'Yaver gives your data to nobody but those named on this page, unless the law obliges the publisher to. It is not sold and not used for advertising.',
    },

    claude: {
      call: 'Before the call, Claude checks whether Yaver may make it. During the call it gets the text of the conversation as it goes on, because it decides what Yaver says. Afterwards it writes the report. For this it also gets the request and the name of the person who asked for the call.',
      report:
        'Before the call, Claude checks whether Yaver may make it. After the call it gets the text of the conversation and writes the report. For this it also gets the request and the name of the person who asked for the call. It takes no part in the conversation itself.',
      simulated:
        'Claude can write the report on a simulated call. For this it gets the request, the name of the person who made it and the text of the example conversation.',
    },

    keep: {
      title: 'How long is the data stored?',
      call: (days: string) =>
        `Everything about the call: as long as the person who asked for it keeps the task in the app, but at most ${days} after it is finished.`,
      simulated: (days: string) =>
        `What is stored with a task: as long as the person who uses the app keeps the task, but at most ${days} after it is finished.`,
      notes: (days: string) =>
        `If this person puts something from it on their list, that note stays until they delete it, but at most a year. A reminder for a certain day is deleted ${days} after that day.`,
      again:
        'Your number in the server’s memory: for 24 hours after a call, even if the call is deleted. That is how the server makes sure that nobody is called again and again.',
      copies: 'In backup copies: at most 8 days longer.',
      blocked: (mail: Text) =>
        html`Your number on the list of blocked numbers: as long as the service exists. That is what the list is for. If you want to be taken off it, write to ${mail}.`,
    },

    rights: {
      title: 'Your rights',
      text: 'You have the right to know what is stored about you and to get a copy of it (Art. 15 GDPR), to have wrong details corrected (Art. 16), to have your data deleted (Art. 17) and to have its processing restricted (Art. 18). Your right to object is at the top of this page.',
      how: (mail: Text) =>
        html`Write to ${mail}. Please give your phone number and, if you were called, say roughly when that was, so that the call can be found.`,
    },
  },
};

const DE: Words = {
  locale: 'de-DE',
  eurLex: 'deu',
  self: 'Deutsch',
  languages: 'Sprache',
  morePages: 'Weitere Seiten',
  asOf: (day) => `Stand: ${day}`,
  days: (count) => (count === 1 ? 'einem Tag' : `${count} Tagen`),

  pages: {
    home: 'Was ist Yaver?',
    called: 'Hat Yaver Sie angerufen?',
    privacy: 'Datenschutzerklärung',
    imprint: 'Impressum',
  },

  missing: {
    title: 'Noch nicht für andere Menschen gedacht',
    text: 'Name, Anschrift und E-Mail-Adresse der Person, die diesen Server betreibt, fehlen hier noch. Solange sie nicht eingetragen sind, ist dieser Server nicht für andere Menschen gedacht.',
    details: '[Name, Anschrift und E-Mail-Adresse fehlen noch.]',
    email: '[E-Mail-Adresse fehlt noch]',
  },

  simulated:
    'Im Moment werden Anrufe auf diesem Server nur simuliert: Kein Telefon klingelt, und niemand wird angerufen.',

  home: {
    calledHint:
      'Wer Sie angerufen hat und warum, was mit dem Gesagten geschieht und wie Sie dafür sorgen, dass Ihre Nummer nicht mehr angerufen wird.',
    what: 'Yaver ist ein KI-Sekretär, eine App für das iPhone. Yaver telefoniert für die Menschen, die die App nutzen, auf Deutsch, Türkisch oder Englisch – zum Beispiel mit einer Arztpraxis, einem Amt, einem Geschäft oder dem Vermieter. Wer die App nutzt, kann das laufende Gespräch als Text mit Übersetzung mitlesen und bekommt danach einen kurzen Bericht.',
    letters:
      'Yaver erklärt auch Briefe und schreibt Briefe, Nachrichten und Antworten für Formulare.',
    forUsers:
      'Dies ist der Server der App. Wenn Sie Yaver nutzen, gibt es hier nichts zu tun: Öffnen Sie die App auf Ihrem iPhone.',
  },

  imprint: {
    who: 'Verantwortlich für die App Yaver, für diesen Server und für diese Seiten:',
  },

  officer: (line) => `Datenschutzbeauftragte/-r: ${line}`,

  objection: 'Ihr Widerspruchsrecht',

  noAutomaticDecision:
    'Yaver trifft keine automatisierten Entscheidungen, die für Sie rechtliche Wirkung haben oder Sie in ähnlicher Weise erheblich beeinträchtigen (Art. 22 DSGVO).',

  log: {
    kept: (days) => `Einträge im Serverprotokoll werden nach ${days} gelöscht.`,
    keptThere:
      'Einträge im Serverprotokoll bleiben so lange, wie das Hosting-Unternehmen Protokolle aufbewahrt.',
  },
  deletedCall:
    'Wird ein Anruf gelöscht, behält der Server noch etwa einen Monat lang die Kennnummer, die der Anruf beim Telefondienst hat, damit er nicht ein zweites Mal gespeichert wird.',

  phoneTitle: (name) => `Der Telefondienst: ${name}`,
  more: (policy) =>
    html`Mehr dazu, auch zur Speicherdauer: ${policy}.`,

  phone: {
    telnyx: {
      name: 'Telnyx',
      company: 'Telnyx LLC, Austin, Texas, USA',
      certified: 'Telnyx LLC',
      policy: 'Datenschutzerklärung von Telnyx',
      announced: 'Das Gespräch wird automatisch mitgeschrieben.',
      short:
        'Damit Yaver anrufen kann, bekommen der Telefondienst Telnyx und Claude, die KI von Anthropic, die nötigen Daten.',
      sound: 'Yaver macht und speichert keine Tonaufnahme.',
      does: [
        'Telnyx verbindet den Anruf über das öffentliche Telefonnetz. Der Dienst bekommt die Nummer, die angerufen wird, und hört das Gespräch, während es läuft. Er wandelt das Gesagte für den Yaver-Server in Text um und den Text, den Yaver sagen soll, in Sprache. Das geschieht im Auftrag des Anbieters von Yaver (Art. 28 DSGVO).',
        'Telnyx nutzt dafür weitere Dienste: zurzeit Deepgram und Google für die Spracherkennung und Microsoft für die Stimme.',
        'Yaver macht und speichert keine Tonaufnahme. Telnyx darf Anrufe stichprobenartig aufzeichnen, um sie auf Betrug und Missbrauch zu prüfen. Nach den Bedingungen von Telnyx beschränkt sich das in der Regel auf das, was Yaver sagt.',
        'Telnyx speichert Verbindungsdaten (Nummern, Uhrzeit, Dauer) für die Abrechnung. Nach dem Vertrag darf Telnyx sie auch in eigener Verantwortung nutzen: um Betrug und Missbrauch zu bekämpfen, um gesetzliche Pflichten zu erfüllen und um seine Dienste zu verbessern. Das Gesagte darf Telnyx zur Verbesserung seiner Dienste nur nutzen, wenn vorher alles entfernt wurde, was erkennen lässt, um wen es geht.',
      ],
    },
    twilio: {
      name: 'Twilio',
      company:
        'Twilio Ireland Limited, Dublin, Irland, und Twilio Inc., San Francisco, Kalifornien, USA',
      certified: 'Twilio Inc.',
      policy: 'Datenschutzhinweise von Twilio',
      announced: 'Das Gespräch wird automatisch mitgeschrieben.',
      short:
        'Damit Yaver anrufen kann, bekommen der Telefondienst Twilio und Claude, die KI von Anthropic, die nötigen Daten.',
      sound: 'Yaver macht und speichert keine Tonaufnahme.',
      does: [
        'Twilio verbindet den Anruf über das öffentliche Telefonnetz. Der Dienst bekommt die Nummer, die angerufen wird, und hört das Gespräch, während es läuft. Er wandelt das Gesagte für den Yaver-Server in Text um und den Text, den Yaver sagen soll, in Sprache. Das geschieht im Auftrag des Anbieters von Yaver (Art. 28 DSGVO).',
        'Twilio nutzt dafür weitere Dienste: zurzeit Deepgram für die Spracherkennung und ElevenLabs für die Stimme.',
        'Yaver macht und speichert keine Tonaufnahme. Den Text dieser Anrufe speichert Twilio standardmäßig nicht.',
        'Twilio speichert Verbindungsdaten (Nummern, Uhrzeit, Dauer) für die Abrechnung. Nach dem Vertrag darf Twilio diese Daten und, soweit nötig, auch das Gesagte in eigener Verantwortung nutzen: für die Sicherheit, gegen Betrug und Missbrauch, zur Erfüllung gesetzlicher Pflichten, für die Geschäftsplanung und zur Verbesserung seiner Dienste.',
      ],
    },
    retell: {
      name: 'Retell AI',
      company: 'Retell AI, Inc., Redwood City, Kalifornien, USA',
      certified: 'Retell AI, Inc.',
      policy: 'Datenschutzerklärung von Retell',
      announced: 'Das Gespräch wird aufgezeichnet.',
      short:
        'Damit Yaver anrufen kann, bekommen der Telefondienst Retell AI und Claude, die KI von Anthropic, die nötigen Daten.',
      sound:
        'Retell AI zeichnet jeden Anruf auf. Gleich nach dem Anruf lässt der Yaver-Server die Aufnahme dort löschen.',
      does: [
        'Retell verbindet den Anruf über das öffentliche Telefonnetz und führt das Gespräch selbst, mit einem Sprachmodell eigener Wahl. Dafür bekommt der Dienst die Nummer, die angerufen wird, den Auftrag und den Namen der Person, für die Yaver anruft.',
        'Retell hört das Gespräch, schreibt es mit und zeichnet den Ton auf. Wer angerufen wird, erfährt das gleich zu Beginn.',
        'Gleich nach dem Anruf lässt der Yaver-Server den Anruf samt Aufnahme bei Retell löschen. Retell gibt an, dass einige Grunddaten des Anrufs dort bleiben.',
        'Retell gibt außerdem an, dass es Anrufe auch für eigene Zwecke aufzeichnen oder überwachen kann: um die Qualität zu prüfen, für die Sicherheit und um seine Dienste zu verbessern.',
        'Nach seinen Bedingungen darf Retell Anrufdaten nutzen, um seine Dienste und KI-Modelle zu verbessern – nachdem Merkmale entfernt wurden, die Personen erkennbar machen, und die Daten mit anderen Daten zusammengefasst wurden.',
      ],
    },
  },

  claude: {
    title: 'Claude, die KI von Anthropic',
    company:
      'Anthropic Ireland, Limited, Dublin, Irland, und Anthropic, PBC, San Francisco, Kalifornien, USA',
    terms:
      'Anthropic verarbeitet diese Daten im Auftrag des Anbieters von Yaver (Art. 28 DSGVO) und darf seine KI-Modelle nicht damit trainieren. In der Regel löscht Anthropic sie innerhalb von 30 Tagen. Länger speichern darf Anthropic sie, wenn das Gesetz es verlangt oder um Verstöße gegen seine Nutzungsrichtlinie zu bekämpfen: Markieren seine Systeme sie als Verstoß, bleibt der Text bis zu zwei Jahre gespeichert und die Bewertung durch diese Systeme bis zu sieben Jahre.',
    policy: 'Seite von Anthropic für Geschäftskunden',
    policyUrl:
      'https://privacy.claude.com/de/articles/7996866-wie-lange-speichern-sie-die-daten-meiner-organisation',
  },

  hosting: {
    title: 'Das Hosting-Unternehmen',
    does: 'Der Server läuft bei einem Hosting-Unternehmen. Es speichert die Daten des Servers im Auftrag des Anbieters von Yaver (Art. 28 DSGVO).',
  },

  abroad: {
    title: 'Verarbeitung in den USA',
    intro:
      'Daten dürfen nur unter bestimmten Voraussetzungen aus der EU in die USA übermittelt werden. Diese Voraussetzungen sind hier so erfüllt:',
    certified: (company, official, decision) =>
      html`${company} ist nach dem Datenschutzrahmen EU-USA (EU-U.S. Data Privacy Framework) zertifiziert (${official}). Die EU-Kommission hat festgestellt, dass Daten bei zertifizierten Unternehmen angemessen geschützt sind (${decision}).`,
    list: 'amtliche Liste',
    decision: 'Angemessenheitsbeschluss',
    otherwiseClauses: (name) =>
      `Für den Fall, dass die Zertifizierung endet, enthält der Vertrag mit ${name} auch die EU-Standardvertragsklauseln.`,
    otherwiseRules: (text) =>
      html`Endet die Zertifizierung, gelten stattdessen Twilios verbindliche interne Datenschutzvorschriften (Binding Corporate Rules) für die ganze Unternehmensgruppe (Art. 47 DSGVO, ${text}). Wo diese nicht gelten, enthält der Vertrag mit Twilio die EU-Standardvertragsklauseln.`,
    retell:
      'Die Vereinbarung zur Auftragsverarbeitung mit Retell AI enthält die EU-Standardvertragsklauseln.',
    anthropic:
      'Anthropic speichert die Daten in den USA und kann sie auch in anderen Ländern verarbeiten. Grundlage dafür sind die EU-Standardvertragsklauseln im Vertrag mit Anthropic.',
    clauses: (text) =>
      html`Die EU-Standardvertragsklauseln sind Vertragsklauseln, die die EU-Kommission für die Übermittlung von Daten in Länder außerhalb der EU beschlossen hat (${text}).`,
    text: 'Wortlaut',
    contracts: (contracts) =>
      html`Die Vertragsbedingungen können Sie im Internet nachlesen: ${contracts}.`,
    copy: (mail) => html`Sie können auch eine Kopie anfordern: ${mail}.`,
  },

  complaint: (germany, europe) =>
    html`Sie können sich auch bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), zum Beispiel dort, wo Sie leben oder arbeiten, oder dort, wo der Anbieter ansässig ist. Anschriften: ${germany}, ${europe}.`,
  germany: 'Deutschland',
  europe: 'alle Länder der EU',

  writing: {
    title: 'Wenn Sie dem Anbieter schreiben',
    use: 'Ihre E-Mail wird nur verwendet, um Ihnen zu antworten und Ihr Anliegen zu erledigen. Geht es um Ihre Datenschutzrechte, ist die Rechtsgrundlage Art. 6 Abs. 1 lit. c DSGVO: Das Gesetz verpflichtet den Anbieter zu einer Antwort. Bei Fragen zur Nutzung der App ist es Art. 6 Abs. 1 lit. b, bei allem anderen Art. 6 Abs. 1 lit. f: das berechtigte Interesse, Ihnen zu antworten.',
    kept: 'Gespeichert wird die E-Mail bei dem E-Mail-Dienst, den der Anbieter nutzt. Spätestens nach 12 Monaten wird sie gelöscht, sofern kein Gesetz eine längere Aufbewahrung verlangt.',
    google: (policy) =>
      html`Dieser E-Mail-Dienst ist Google (Gmail). Google kann E-Mails auch in den USA verarbeiten und gibt an, nach dem Datenschutzrahmen EU-USA zertifiziert zu sein (${policy}).`,
    policy: 'Datenschutzerklärung von Google',
  },

  turkishLaw: {
    title: 'Wenn das türkische Datenschutzrecht für Sie gilt',
    users:
      'Ihre Daten werden elektronisch über die App erhoben. Rechtsgründe nach dem türkischen Gesetz zum Schutz personenbezogener Daten (KVKK, Gesetz Nr. 6698) sind die Erfüllung des Vertrags (Artikel 5 Absatz 2 Buchstabe c), das berechtigte Interesse des Anbieters (Artikel 5 Absatz 2 Buchstabe f) und, bei Angaben zu Ihrer Gesundheit, Ihre ausdrückliche Einwilligung (Artikel 6 Absatz 3 Buchstabe a).',
    called:
      'Ihre Daten werden elektronisch erhoben: aus dem, was die Person, die den Anruf in Auftrag gegeben hat, in die App schreibt, und aus dem Telefongespräch. Rechtsgrund nach dem türkischen Gesetz zum Schutz personenbezogener Daten (KVKK, Gesetz Nr. 6698) ist das berechtigte Interesse des Anbieters, also des Verantwortlichen, diesen Dienst anzubieten (Artikel 5 Absatz 2 Buchstabe f).',
    rights:
      'Sie haben auch die Rechte aus Artikel 11 dieses Gesetzes. Sie können unter anderem erfahren, ob und wozu Ihre Daten verarbeitet werden und an wen sie in der Türkei oder im Ausland weitergegeben werden. Sie können Ihre Daten berichtigen oder löschen lassen und verlangen, dass alle, die sie bekommen haben, davon erfahren. Sie können einem für Sie nachteiligen Ergebnis widersprechen, das allein auf einer automatisierten Auswertung beruht. Und Sie können Schadensersatz verlangen, wenn Ihnen durch eine unrechtmäßige Verarbeitung ein Schaden entstanden ist.',
    how: (mail, authority) =>
      html`Schreiben Sie zuerst an ${mail}. Sie haben Anspruch auf eine Antwort innerhalb von 30 Tagen (Artikel 13). Wird Ihr Antrag abgelehnt, genügt Ihnen die Antwort nicht oder kommt sie nicht rechtzeitig, können Sie sich bei der türkischen Datenschutzbehörde beschweren (${authority}): innerhalb von 30 Tagen, nachdem Sie von der Antwort erfahren haben, in jedem Fall aber innerhalb von 60 Tagen nach Ihrem Antrag (Artikel 14).`,
  },

  privacy: {
    intro:
      'Hier steht, was mit Ihren Daten geschieht, wenn Sie die App Yaver mit diesem Server nutzen. Der Anbieter der App betreibt den Server für alle, die sie nutzen.',
    ownServer:
      'Wenn Sie einen eigenen Yaver-Server betreiben und Ihre App mit ihm verbunden ist, gilt diese Seite nicht.',

    short: {
      title: 'Das Wichtigste in Kürze',
      account:
        'Sie brauchen kein Konto. Yaver fragt nicht nach einer E-Mail-Adresse, einem Passwort oder Ihrer eigenen Telefonnummer.',
      letters: 'Für Briefe, Nachrichten und Formulare bekommt Claude, die KI von Anthropic, den Text.',
      usa: 'Dafür werden Daten in den USA verarbeitet.',
      keep: (days) =>
        `Erledigte Aufgaben werden nach ${days} gelöscht. In der App können Sie Ihre Daten jederzeit selbst löschen.`,
      noAds: 'Es gibt keine Werbung und kein Tracking, und Daten werden nicht verkauft.',
    },

    who: {
      title: 'Wer ist verantwortlich?',
      text: 'Verantwortlich für Ihre Daten ist der Anbieter von Yaver – der „Verantwortliche“ im Sinne der Datenschutz-Grundverordnung der EU (DSGVO):',
    },

    stored: {
      title: 'Was der Server über Sie speichert',
      key: html`<strong>Der Schlüssel Ihres iPhone.</strong> Wenn Sie die App zum ersten Mal nutzen, gibt der Server Ihrem iPhone einen zufälligen Schlüssel. Der Server selbst behält davon nur einen digitalen Fingerabdruck (SHA-256), aus dem sich der Schlüssel nicht errechnen lässt, dazu eine zufällige Nutzernummer, den Tag, an dem sie angelegt wurde, und den Tag, an dem sie zuletzt benutzt wurde.`,
      details: html`<strong>Ihre Angaben.</strong> Der Name, den Sie eintragen (Yaver nennt ihn zu Beginn jedes Anrufs), die Sprache Ihrer Berichte und die Sprache, in der Ihre Anrufe meist geführt werden.`,
      tasks: html`<strong>Ihre Aufgaben.</strong> Ihr Auftrag, die Nummer, die angerufen werden soll, die Sprache, der verwendete Name, der Bearbeitungsstand, die Uhrzeiten und die Dauer, die Mitschrift des Gesprächs und der Bericht. Der Bericht enthält eine Zusammenfassung und sagt, was Sie noch tun müssen und bis wann. Außerdem Ihre Erinnerungen und Wiedervorlagen.`,
      letters: html`<strong>Briefe und Dokumente.</strong> Der Text, den Sie getippt, eingefügt oder gescannt haben, und die Briefe, Nachrichten und Formularantworten, die für Sie geschrieben wurden.`,
      counts: html`<strong>Zähler.</strong> Wie viele Anrufe, Anrufversuche und Briefe es heute und in diesem Monat gab. Das hält Kosten und Missbrauch in Grenzen.`,
      blocked: html`<strong>Gesperrte Nummern.</strong> Eine Liste der Telefonnummern, die nicht mehr angerufen werden dürfen, jeweils mit dem Datum der Sperrung.`,
      log: html`<strong>Das Serverprotokoll.</strong> Es zeigt eine kurze zufällige Nutzernummer, Telefonnummern nur mit den ersten drei und den letzten zwei Zeichen, wie lange etwas gedauert hat und welche Fehler aufgetreten sind. Es enthält keine Namen, keine Aufträge und keine Gespräche.`,
      address: html`<strong>Ihre IP-Adresse.</strong> Das ist die Adresse Ihrer Internetverbindung. Der Server prüft sie, wenn Ihr iPhone seinen Schlüssel bekommt und immer wenn Sie einen Anruf oder einen Text in Auftrag geben. Er behält sie höchstens 24 Stunden im Arbeitsspeicher, nur damit niemand massenhaft Schlüssel abholen oder Anrufe und Texte in Auftrag geben kann. Yaver speichert sie nie dauerhaft und schreibt sie in kein Protokoll. Das Hosting-Unternehmen verarbeitet IP-Adressen, um die Verbindung herzustellen.`,
    },

    iphone: {
      title: 'Was auf Ihrem iPhone bleibt und was Apple bekommt',
      photos:
        'Fotos von Briefen: Die App erkennt den Text auf dem iPhone und sendet das Foto nie. Nur der Text geht an den Yaver-Server, und zwar erst, wenn Sie die Aufgabe senden.',
      draft:
        'Was Sie getippt oder aus einem Foto eingelesen, aber noch nicht gesendet haben, bleibt auf dem iPhone, damit Sie später weitermachen können. Es wird gelöscht, sobald Sie es gesendet haben und es angekommen ist, oder mit „Alle meine Daten löschen“.',
      translation: 'Übersetzungen eines Gesprächs entstehen auf dem iPhone.',
      speech:
        'Spracherkennung im Live-Übersetzer: Kann Ihr iPhone die Sprache selbst erkennen, bleibt der Ton auf dem iPhone. Kann es das nicht, sendet iOS den Ton an Apple, und der Übersetzer weist Sie darauf hin.',
      notOurs: 'Übersetzungen und Ton laufen nicht über den Yaver-Server.',
      apple: (policy) =>
        html`Die App bekommen Sie aus dem App Store von Apple. Was Apple mit Daten macht, steht in der ${policy}.`,
      policy: 'Datenschutzrichtlinie von Apple',
      policyUrl: 'https://www.apple.com/legal/privacy/de-ww/',
      crashes:
        'Absturzberichte und Statistiken zur App gibt Apple nur dann an den Anbieter von Yaver weiter, wenn Sie das auf Ihrem iPhone erlauben (Einstellungen → Datenschutz & Sicherheit → Analyse & Verbesserungen → Mit App-Entwicklungsteams teilen), und nur in einer Form, in der Sie nicht persönlich erkennbar sind. Wenn Sie eine Testversion über TestFlight ausprobieren, bekommt der Anbieter Absturzberichte immer, zusammen mit Ihrem iPhone-Modell und dem Feedback, das Sie senden – und mit Ihrem Namen und Ihrer E-Mail-Adresse, falls Sie per E-Mail eingeladen wurden. Das hilft, Fehler zu finden und zu beheben (Art. 6 Abs. 1 lit. f DSGVO).',
      help: (policy) =>
        html`„Hilfe und Kontakt“ und „Ein Problem mit diesem Ergebnis melden“ in der App öffnen Seiten von GitHub, Inc. (USA) in Ihrem Browser. GitHub verarbeitet dann Ihre IP-Adresse (${policy}).`,
      githubPolicy: 'Datenschutzerklärung von GitHub',
    },

    purposes: {
      title: 'Wozu und auf welcher Rechtsgrundlage?',
      service:
        'Um Ihre Aufträge zu erledigen: Art. 6 Abs. 1 lit. b DSGVO (Erfüllung eines Vertrags).',
      health:
        'Wenn das, was Sie an Yaver senden, etwas über Ihre Gesundheit verrät: Ihre ausdrückliche Einwilligung, Art. 9 Abs. 2 lit. a DSGVO. Mehr dazu im nächsten Abschnitt.',
      protection:
        'Für die Obergrenzen bei Anrufen und Briefen, den Schutz vor Missbrauch, das Serverprotokoll und die Liste der gesperrten Nummern: Art. 6 Abs. 1 lit. f DSGVO. Das berechtigte Interesse besteht darin, dass der Dienst nicht missbraucht wird, bezahlbar bleibt und niemanden stört, der nicht angerufen werden möchte.',
      needed:
        'Für einen Anruf braucht Yaver Ihren Namen, die Nummer, die angerufen werden soll, und Ihr Anliegen. Ohne diese Angaben ist der Anruf nicht möglich.',
      neededToWrite:
        'Für Briefe, Nachrichten und Formulare braucht Yaver den Text oder eine Angabe, was geschrieben werden soll.',
      voluntary:
        'Sie müssen diese Angaben nicht machen und die Erlaubnis nicht geben; dann kann Yaver aber nicht tun, worum Sie bitten.',
      check:
        'Vor einem Anruf prüft Claude, ob Yaver ihn machen darf: keine Notrufe, keine Belästigung, keine Werbung. Das entscheidet nur darüber, ob Yaver diesen Anruf macht.',
    },

    health: {
      title: 'Angaben zur Gesundheit und Ihre Erlaubnis',
      why: 'Ein Auftrag verrät oft etwas über Ihre Gesundheit, zum Beispiel wenn Sie einen Arzttermin brauchen. Solche Angaben schützt das Gesetz besonders. Deshalb fragt die App Sie um Erlaubnis, bevor sie zum ersten Mal einen Auftrag von Ihnen sendet („Ihre Daten und KI-Dienste“). Mit dieser Erlaubnis willigen Sie ausdrücklich ein, dass auch Angaben zu Ihrer Gesundheit verarbeitet werden.',
      withdraw: (mail) =>
        html`Sie können Ihre Erlaubnis in der App jederzeit widerrufen: Einstellungen → Ihre Daten → „Erlaubnis widerrufen“. Das gilt ab diesem Zeitpunkt; was vorher geschehen ist, bleibt rechtmäßig (Art. 7 Abs. 3 DSGVO). Was schon gespeichert ist, können Sie sofort selbst löschen, wie unten beschrieben; oder Sie schreiben an ${mail}, dann löscht es der Anbieter (Art. 17 Abs. 1 lit. b DSGVO).`,
    },

    recipients: {
      title: 'Wer bekommt was?',
      person: 'Die Person, die angerufen wird',
      personHears:
        'Die angerufene Person hört Ihren Namen und erfährt, worum es geht. Angezeigt wird ihr die Nummer von Yaver, nie Ihre eigene.',
      others: 'Sonst niemand',
      nobody:
        'An andere als die auf dieser Seite Genannten gibt Yaver Ihre Daten nicht weiter, außer wenn ein Gesetz den Anbieter dazu verpflichtet. Es gibt keine Werbung, kein Tracking und keine Nutzungsanalyse, und Daten werden nicht verkauft.',
    },

    claude: {
      check:
        'Vor einem Anruf bekommt Claude Ihren Auftrag und Ihren Namen und prüft, ob Yaver diesen Anruf machen darf.',
      call: 'Während des Anrufs bekommt Claude laufend auch den Text des Gesprächs, denn Claude entscheidet, was Yaver sagt. Danach schreibt Claude Ihren Bericht.',
      report:
        'Nach dem Anruf bekommt Claude den Text des Gesprächs und schreibt Ihren Bericht. Am Gespräch selbst ist Claude nicht beteiligt.',
      simulated:
        'Claude kann auch den Bericht über einen simulierten Anruf schreiben. Dafür bekommt Claude Ihren Auftrag, Ihren Namen und den Text des Beispielgesprächs.',
      letters:
        'Wenn Yaver Ihnen einen Brief oder ein Dokument erklären oder einen Brief, eine Nachricht oder eine Formularantwort für Sie schreiben soll, bekommt Claude den Text, Ihren Auftrag und Ihren Namen (für die Unterschrift). Briefe enthalten oft private Angaben, zum Beispiel zu Ihrer Gesundheit, Ihren Finanzen oder Ihrer Aufenthaltserlaubnis. Überlegen Sie vor dem Senden, ob Sie damit einverstanden sind, dass Anthropic einen solchen Brief verarbeitet.',
    },

    keep: {
      title: 'Wie lange werden die Daten gespeichert?',
      tasks: (days) =>
        `Erledigte Aufgaben werden samt Mitschrift und Bericht nach ${days} automatisch gelöscht. Bei einer Erinnerung, die Sie für einen bestimmten Tag einstellen, zählt diese Frist ab diesem Tag. Was Sie sonst auf Ihre Liste setzen, bleibt, bis Sie es löschen, höchstens aber ein Jahr.`,
      account:
        'Ihre Nutzernummer, Ihr Name und Ihre Einstellungen werden gelöscht, wenn Sie die App ein Jahr lang nicht genutzt haben.',
      counts:
        'Ihre Zähler werden gelöscht, sobald der Tag oder der Monat vorbei ist, für den sie gelten.',
      again:
        'Nach einem Anruf behält der Server die angerufene Nummer 24 Stunden lang zusammen mit Ihrer Nutzernummer im Arbeitsspeicher, auch wenn Sie den Anruf löschen. So sorgt er dafür, dass niemand immer wieder angerufen wird.',
      copies: 'Aus Sicherungskopien verschwinden gelöschte Daten nach höchstens 8 Tagen.',
      blocked:
        'Die Liste der gesperrten Nummern bleibt, solange es den Dienst gibt. Genau dafür ist sie da.',
    },

    remove: {
      title: 'Ihre Daten selbst löschen',
      how: 'In der App können Sie eine einzelne Aufgabe löschen („Diese Aufgabe löschen“) oder alles auf einmal: Einstellungen → Ihre Daten → „Alle meine Daten löschen“.',
      rest: 'Danach hat der Server noch die zufällige Nutzernummer mit den Tagen, an denen sie angelegt und zuletzt benutzt wurde, den Fingerabdruck des Schlüssels und die Zähler für heute und diesen Monat, bis der Monat vorbei ist. Sonst ließe sich durch Löschen die monatliche Obergrenze umgehen. Öffnen Sie die App danach wieder, bleiben Nutzernummer und Fingerabdruck, solange Sie sie nutzen. Für die Nummer im Arbeitsspeicher, das Serverprotokoll und die Sicherungskopien gelten die oben genannten Fristen.',
      elsewhere:
        'Was der Telefondienst und Anthropic selbst gespeichert haben, löschen sie nach ihren eigenen Fristen.',
      atAnthropic:
        'Was Anthropic selbst gespeichert hat, löscht Anthropic nach seinen eigenen Fristen.',
      app: 'Wenn Sie nur die App von Ihrem iPhone entfernen, bleiben Ihre Daten auf dem Server, bis die oben genannten Fristen abgelaufen sind. Löschen Sie Ihre Daten deshalb vorher in der App.',
    },

    rights: {
      title: 'Ihre Rechte',
      intro: 'Sie haben das Recht,',
      list: [
        'Auskunft darüber zu verlangen, was über Sie gespeichert ist, und eine Kopie davon zu bekommen (Art. 15 DSGVO);',
        'falsche Angaben berichtigen zu lassen (Art. 16);',
        'Ihre Daten löschen zu lassen (Art. 17);',
        'die Verarbeitung Ihrer Daten einschränken zu lassen (Art. 18);',
        'Ihre Daten in einem gängigen, maschinenlesbaren Format zu bekommen oder an jemand anderen übertragen zu lassen (Datenübertragbarkeit, Art. 20);',
        'Ihre Einwilligung (in der App: „Erlaubnis“) jederzeit mit Wirkung für die Zukunft zu widerrufen (Art. 7 Abs. 3).',
      ],
      how: (mail) =>
        html`Vieles davon können Sie in der App selbst tun. Für alles andere schreiben Sie an ${mail}. Weil es kein Konto gibt, geben Sie bitte Ihre Nutzernummer an, damit sich Ihre Daten finden lassen. Die App zeigt sie unter Einstellungen → Ihre Daten.`,
      object: (mail) =>
        html`Sie können jederzeit aus Gründen, die sich aus Ihrer besonderen Situation ergeben, jeder Verarbeitung Ihrer Daten widersprechen, die auf Art. 6 Abs. 1 lit. f DSGVO beruht (Art. 21 DSGVO). Das betrifft die Obergrenzen, den Schutz vor Missbrauch, das Serverprotokoll, die Liste der gesperrten Nummern und diese Webseiten. Schreiben Sie an ${mail}.`,
    },

    others: {
      title: 'Die Menschen, die Yaver für Sie anruft',
      text: (page) => html`Auch sie haben Rechte. Was für sie gilt, steht auf der Seite „${page}“.`,
    },
    adults: {
      title: 'Nur für Erwachsene',
      text: 'Yaver ist nur für Erwachsene: Sie müssen mindestens 18 Jahre alt sein.',
    },
    web: {
      title: 'Diese Webseiten',
      text: 'Diese Seiten setzen keine Cookies, führen keinen Programmcode aus und laden nichts von anderen Servern. Das Hosting-Unternehmen verarbeitet Ihre IP-Adresse, weil die Seite sonst nicht an Ihr Gerät übertragen werden könnte. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO: das berechtigte Interesse, Ihnen diese Seiten zeigen zu können.',
    },
    changes: {
      title: 'Änderungen',
      text: 'Wenn sich ändert, was Yaver mit Daten tut, wird diese Seite aktualisiert, und das Datum oben ändert sich.',
    },
  },

  called: {
    intro:
      'Yaver ist ein KI-Assistent: eine App, die für Menschen telefoniert, die die Landessprache nicht gut sprechen. Hat Yaver Sie angerufen, dann hat jemand, der die App nutzt, genau diesen Anruf in Auftrag gegeben, zum Beispiel um einen Termin mit Ihnen zu vereinbaren. Hier steht, wer verantwortlich ist, was mit Ihren Daten geschieht und wie Sie weitere Anrufe verhindern.',
    introSimulated:
      'Yaver ist ein KI-Assistent: eine App, die für Menschen telefoniert, die die Landessprache nicht gut sprechen. Hier steht, wer verantwortlich ist, was mit Ihren Daten geschieht und was Sie tun können.',
    butCalled: (mail) =>
      html`Haben Sie trotzdem einen Anruf bekommen, der angeblich von Yaver kam? Bitte schreiben Sie an ${mail} und nennen Sie Tag und Uhrzeit des Anrufs.`,

    stop: (mail) =>
      html`<strong>Sie möchten solche Anrufe nicht mehr bekommen?</strong> Sagen Sie es während des Anrufs: Yaver beendet ihn dann und setzt Ihre Nummer auf die Liste der gesperrten Nummern. Oder schreiben Sie an ${mail} und geben Sie Ihre Nummer an. Danach kann niemand, der diesen Server nutzt, Ihre Nummer noch einmal anrufen lassen. Einen Grund müssen Sie nicht nennen.`,
    stopInWriting: (mail) =>
      html`<strong>Sie möchten nicht von Yaver angerufen werden?</strong> Schreiben Sie an ${mail} und geben Sie Ihre Nummer an. Ihre Nummer kommt dann auf die Liste der gesperrten Nummern, und niemand, der diesen Server nutzt, kann sie anrufen lassen. Einen Grund müssen Sie nicht nennen.`,
    object:
      'Sie können auch jeder anderen Verarbeitung Ihrer Daten jederzeit aus Gründen widersprechen, die sich aus Ihrer besonderen Situation ergeben (Art. 21 der Datenschutz-Grundverordnung der EU, DSGVO). Schreiben Sie an dieselbe Adresse.',

    who: {
      title: 'Wer hat Sie angerufen?',
      text: 'Yaver, eine KI, im Auftrag einer Person, die die App nutzt. Den Namen dieser Person nennt Yaver zu Beginn des Anrufs. Die Nummer, die Sie gesehen haben, gehört zu Yaver, nicht zu dieser Person.',
      responsibleTitle: 'Wer ist verantwortlich?',
      responsible:
        'Verantwortlich für das, was Yaver tut, und für Ihre Daten ist der Anbieter von Yaver:',
    },

    when: {
      title: 'Wann ruft Yaver an?',
      asked:
        'Nur wenn jemand, der die App nutzt, genau diesen Anruf in Auftrag gibt. Von sich aus ruft Yaver nie an.',
      noAds: 'Nie für Werbung.',
      hours: (from, to) =>
        `Nur zwischen ${from} und ${to} Uhr, nach der Uhrzeit in dem Land, zu dem die Nummer gehört.`,
      often: 'Wie oft eine Nummer pro Tag angerufen werden kann, ist begrenzt – für alle Nutzer zusammen.',
      countries: (codes) => `Nur Nummern, die mit ${codes} beginnen.`,
      report: (mail) =>
        html`Klang ein Anruf von Yaver nach Werbung oder Betrug? Bitte schreiben Sie an ${mail} und nennen Sie Tag und Uhrzeit des Anrufs.`,
    },

    start: {
      title: 'Was Sie am Telefon hören',
      text: (announced) =>
        `Yaver sagt zuerst, dass eine KI spricht und für wen sie anruft. Dann kommt der Satz: „${announced}“`,
      goodbye:
        'Bevor Yaver sich verabschiedet, weist Yaver Sie auf Ihr Widerspruchsrecht hin und nennt die Internetadresse, unter der Sie mehr dazu lesen können.',
      end: 'Sie können den Anruf jederzeit beenden, ohne einen Grund zu nennen.',
      noAnswer:
        'Zurückrufen können Sie Yaver nicht: Unter der Nummer, von der Yaver anruft, meldet sich niemand.',
    },

    data: {
      title: 'Um welche Daten geht es?',
      number:
        'Ihre Telefonnummer. Sie kommt von der Person, die den Anruf in Auftrag gegeben hat, ebenso alles, was diese Person zu ihrem Anliegen geschrieben hat.',
      words: 'Was Sie im Gespräch sagen, als Text, und Ihr Name, wenn Sie ihn nennen.',
      recording:
        'Eine Tonaufnahme des Anrufs. Der Telefondienst macht sie, und der Yaver-Server lässt sie dort gleich nach dem Anruf löschen.',
      times: 'Datum, Uhrzeit und Dauer des Anrufs.',
      report:
        'Der Bericht, der daraus für die Person geschrieben wird, die den Anruf in Auftrag gegeben hat.',
      log: 'Im Serverprotokoll: die ersten drei und die letzten zwei Zeichen Ihrer Nummer, mit der Uhrzeit und der Dauer des Anrufs.',
      simulated:
        'Wenn jemand, der die App nutzt, Ihre Telefonnummer eingibt oder etwas über Sie schreibt, wird das zusammen mit der Aufgabe dieser Person gespeichert, auch wenn kein Telefon klingelt. Die Angaben stammen von dieser Person.',
      logSimulated:
        'Im Serverprotokoll stehen dann die ersten drei und die letzten zwei Zeichen Ihrer Nummer.',
    },

    purpose: {
      title: 'Wozu und auf welcher Rechtsgrundlage?',
      text: 'Um das Anliegen der Person zu erledigen, die den Anruf in Auftrag gegeben hat, und ihr mitzuteilen, was dabei herausgekommen ist. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO: das berechtigte Interesse dieser Person daran, dass ihr Anliegen erledigt wird, und das des Anbieters daran, diesen Dienst anzubieten.',
      simulated:
        'Um den Auftrag einer Person zu erledigen, die die App nutzt – im Moment nur als Simulation. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO: das berechtigte Interesse dieser Person daran, dass ihr Auftrag erledigt wird, und das des Anbieters daran, diesen Dienst anzubieten.',
      blocked:
        'Steht Ihre Nummer auf der Liste der gesperrten Nummern, bleibt sie dort mit dem Datum der Sperrung gespeichert, damit niemand sie anrufen lassen kann. Auch das beruht auf Art. 6 Abs. 1 lit. f DSGVO: Das berechtigte Interesse besteht darin, dass niemand angerufen wird, der das nicht möchte.',
      log: 'Das Serverprotokoll hilft, Fehler und Missbrauch zu finden. Auch das beruht auf Art. 6 Abs. 1 lit. f DSGVO: Das berechtigte Interesse besteht darin, dass der Dienst funktioniert und nicht missbraucht wird.',
    },

    recipients: {
      title: 'Wer bekommt diese Daten?',
      user: 'Die Person, die den Anruf in Auftrag gegeben hat',
      userReads: 'Diese Person kann die Mitschrift des Gesprächs lesen und bekommt den Bericht.',
      userSimulated: 'Die Person, die die App nutzt',
      userKeeps:
        'Diese Person sieht, was sie selbst geschrieben hat, und den Bericht über den simulierten Anruf.',
      nobody:
        'An andere als die auf dieser Seite Genannten gibt Yaver Ihre Daten nicht weiter, außer wenn ein Gesetz den Anbieter dazu verpflichtet. Yaver verkauft sie nicht und verwendet sie nicht für Werbung.',
    },

    claude: {
      call: 'Vor dem Anruf prüft Claude, ob Yaver ihn machen darf. Während des Anrufs bekommt Claude laufend den Text des Gesprächs, denn Claude entscheidet, was Yaver sagt. Danach schreibt Claude den Bericht. Dafür bekommt Claude auch den Auftrag und den Namen der Person, die den Anruf in Auftrag gegeben hat.',
      report:
        'Vor dem Anruf prüft Claude, ob Yaver ihn machen darf. Nach dem Anruf bekommt Claude den Text des Gesprächs und schreibt den Bericht. Dafür bekommt Claude auch den Auftrag und den Namen der Person, die den Anruf in Auftrag gegeben hat. Am Gespräch selbst ist Claude nicht beteiligt.',
      simulated:
        'Claude kann den Bericht über einen simulierten Anruf schreiben. Dafür bekommt Claude den Auftrag, den Namen der Person, von der er kommt, und den Text des Beispielgesprächs.',
    },

    keep: {
      title: 'Wie lange werden die Daten gespeichert?',
      call: (days) =>
        `Alles zu dem Anruf: solange die Person, die ihn in Auftrag gegeben hat, die Aufgabe in der App behält. Ist die Aufgabe erledigt, wird sie spätestens nach ${days} gelöscht.`,
      simulated: (days) =>
        `Was bei einer Aufgabe gespeichert ist: solange die Person, die die App nutzt, die Aufgabe behält. Ist die Aufgabe erledigt, wird sie spätestens nach ${days} gelöscht.`,
      notes: (days) =>
        `Setzt diese Person etwas daraus auf ihre Liste, bleibt diese Notiz, bis die Person sie löscht, höchstens aber ein Jahr. Bei einer Erinnerung für einen bestimmten Tag zählt die Frist von ${days} ab diesem Tag.`,
      again:
        'Ihre Nummer im Arbeitsspeicher des Servers: 24 Stunden nach einem Anruf, auch wenn der Anruf gelöscht wird. So sorgt der Server dafür, dass niemand immer wieder angerufen wird.',
      copies: 'In Sicherungskopien: höchstens 8 Tage länger.',
      blocked: (mail) =>
        html`Ihre Nummer auf der Liste der gesperrten Nummern: solange es den Dienst gibt. Genau dafür ist die Liste da. Wenn Sie nicht mehr darauf stehen möchten, schreiben Sie an ${mail}.`,
    },

    rights: {
      title: 'Ihre Rechte',
      text: 'Sie haben das Recht, Auskunft darüber zu verlangen, was über Sie gespeichert ist, und eine Kopie davon zu bekommen (Art. 15 DSGVO), falsche Angaben berichtigen zu lassen (Art. 16), Ihre Daten löschen zu lassen (Art. 17) und die Verarbeitung Ihrer Daten einschränken zu lassen (Art. 18). Ihr Widerspruchsrecht finden Sie oben auf dieser Seite.',
      how: (mail) =>
        html`Schreiben Sie an ${mail}. Geben Sie bitte Ihre Telefonnummer an und, falls Sie angerufen wurden, wann das ungefähr war, damit der Anruf zu finden ist.`,
    },
  },
};

const TR: Words = {
  locale: 'tr-TR',
  // EUR-Lex has no Turkish.
  eurLex: 'eng',
  self: 'Türkçe',
  languages: 'Dil',
  morePages: 'Diğer sayfalar',
  asOf: (day) => `Son güncelleme: ${day}`,
  days: (count) => `${count} gün`,

  pages: {
    home: 'Yaver nedir?',
    called: 'Sizi Yaver mi aradı?',
    privacy: 'Gizlilik politikası',
    imprint: 'Künye',
  },

  missing: {
    title: 'Henüz başkalarının kullanımına açık değil',
    text: 'Bu sunucuyu işleten kişinin adı, posta adresi ve e-posta adresi buraya henüz girilmedi. Bunlar girilene kadar bu sunucu başkalarının kullanımı için değildir.',
    details: '[Ad, posta adresi ve e-posta adresi henüz girilmedi.]',
    email: '[e-posta adresi henüz girilmedi]',
  },

  simulated:
    'Şu anda bu sunucuda aramalar yalnızca simüle ediliyor; hiçbir telefon çalmıyor, kimse aranmıyor.',

  home: {
    calledHint:
      'Sizi kimin ve neden aradığını, söylenenlere ne olduğunu ve numaranızın bir daha aranmaması için ne yapabileceğinizi öğrenin.',
    what: 'Yaver, yapay zekâlı bir sekreterdir; iPhone için bir uygulamadır. Uygulamayı kullanan kişilerin yerine Almanca, Türkçe veya İngilizce telefon eder: örneğin bir muayenehaneye, bir resmî daireye, bir mağazaya ya da ev sahibine. Kullanıcılar, konuşulanları görüşme sırasında çevirisiyle birlikte okuyabilir ve ardından kısa bir rapor alır.',
    letters: 'Yaver, mektupları da açıklar; mektup ve mesaj yazar, formlar için yanıt hazırlar.',
    forUsers:
      'Bu, uygulamanın sunucusudur. Yaver’i kullanıyorsanız burada yapmanız gereken bir şey yok: iPhone’unuzda uygulamayı açın.',
  },

  imprint: {
    who: 'Yaver uygulamasının, bu sunucunun ve bu sayfaların sorumlusu:',
  },

  officer: (line) => `Veri koruma görevlisi: ${line}`,

  objection: 'İtiraz hakkınız',

  noAutomaticDecision:
    'Sizin için hukuki sonuç doğuran ya da sizi benzer şekilde önemli ölçüde etkileyen hiçbir karar otomatik olarak verilmez (GDPR md. 22).',

  log: {
    kept: (days) => `Sunucu günlüğündeki kayıtlar ${days} sonra silinir.`,
    keptThere:
      'Sunucu günlüğündeki kayıtlar, barındırma şirketinin günlükleri sakladığı süre boyunca kalır.',
  },
  deletedCall:
    'Bir arama silindiğinde sunucu, aramanın ikinci kez eklenmemesi için telefon hizmetindeki referans numarasını yaklaşık bir ay daha tutar.',

  phoneTitle: (name) => `Telefon hizmeti: ${name}`,
  more: (policy) => html`Bu konu ve verilerin orada ne kadar süre saklandığı hakkında ayrıntılı bilgi: ${policy}.`,

  phone: {
    telnyx: {
      name: 'Telnyx',
      company: 'Telnyx LLC, Austin, Teksas, ABD',
      certified: 'Telnyx LLC',
      policy: 'Telnyx’in gizlilik politikası',
      announced: 'Bu görüşme otomatik olarak yazıya dökülüyor.',
      short:
        'Bir arama için gereken bilgileri hem telefon hizmeti Telnyx hem de Anthropic’in yapay zekâsı Claude alır.',
      sound: 'Yaver ses kaydı yapmaz ve saklamaz.',
      does: [
        'Telnyx, aramayı genel telefon şebekesi üzerinden bağlar. Aranan numarayı alır ve görüşme boyunca konuşulanları duyar. Söylenenleri Yaver’in sunucusu için yazıya, Yaver’in söyleyeceği metni de sese çevirir. Bunu yayıncı adına yapar (GDPR md. 28).',
        'Telnyx, konuşmayı yazıya ve yazıyı sese çevirmek için başka hizmetlerden de yararlanır: şu anda Deepgram ve Google (konuşmayı yazıya çevirir) ile Microsoft (Yaver’in sesini sağlar).',
        'Yaver ses kaydı yapmaz ve saklamaz. Telnyx, dolandırıcılık ve kötüye kullanım açısından incelemek için aramalardan örnekler kaydedebilir. Telnyx’in şartlarına göre bu, kural olarak Yaver’in söyledikleriyle sınırlıdır.',
        'Telnyx, bağlantı verilerini (numaralar, saat, süre) faturalandırma için saklar. Sözleşmesine göre bunları kendi sorumluluğu altında da kullanabilir: dolandırıcılıkla ve kötüye kullanımla mücadele etmek, yasal yükümlülüklerini yerine getirmek ve hizmetlerini geliştirmek için. Söylenenleri ise hizmetlerini geliştirmek için ancak bunların kiminle ilgili olduğunu gösteren bilgileri çıkardıktan sonra kullanabilir.',
      ],
    },
    twilio: {
      name: 'Twilio',
      company:
        'Twilio Ireland Limited (Dublin, İrlanda) ve Twilio Inc. (San Francisco, Kaliforniya, ABD)',
      certified: 'Twilio Inc.',
      policy: 'Twilio’nun gizlilik bildirimi',
      announced: 'Bu görüşme otomatik olarak yazıya dökülüyor.',
      short:
        'Bir arama için gereken bilgileri hem telefon hizmeti Twilio hem de Anthropic’in yapay zekâsı Claude alır.',
      sound: 'Yaver ses kaydı yapmaz ve saklamaz.',
      does: [
        'Twilio, aramayı genel telefon şebekesi üzerinden bağlar. Aranan numarayı alır ve görüşme boyunca konuşulanları duyar. Söylenenleri Yaver’in sunucusu için yazıya, Yaver’in söyleyeceği metni de sese çevirir. Bunu yayıncı adına yapar (GDPR md. 28).',
        'Twilio, konuşmayı yazıya ve yazıyı sese çevirmek için başka hizmetlerden de yararlanır: şu anda Deepgram (konuşmayı yazıya çevirir) ile ElevenLabs (Yaver’in sesini sağlar).',
        'Yaver ses kaydı yapmaz ve saklamaz. Twilio, varsayılan ayarda bu aramaların metnini saklamaz.',
        'Twilio, bağlantı verilerini (numaralar, saat, süre) faturalandırma için saklar. Sözleşmesine göre bunları ve gerektiği ölçüde söylenenleri kendi sorumluluğu altında da kullanabilir: güvenliği sağlamak, dolandırıcılıkla ve kötüye kullanımla mücadele etmek, yasal yükümlülüklerini yerine getirmek, işlerini planlamak ve hizmetlerini geliştirmek için.',
      ],
    },
    retell: {
      name: 'Retell AI',
      company: 'Retell AI, Inc., Redwood City, Kaliforniya, ABD',
      certified: 'Retell AI, Inc.',
      policy: 'Retell’in gizlilik politikası',
      announced: 'Bu görüşme kaydediliyor.',
      short:
        'Bir arama için gereken bilgileri hem telefon hizmeti Retell AI hem de Anthropic’in yapay zekâsı Claude alır.',
      sound:
        'Retell AI, her aramanın sesini kaydeder. Yaver’in sunucusu, aramanın hemen ardından kaydı orada sildirir.',
      does: [
        'Retell, aramayı genel telefon şebekesi üzerinden bağlar ve görüşmeyi kendi seçtiği bir dil modeliyle kendisi yürütür. Bunun için aranan numarayı, isteği ve aramayı isteyen kişinin adını alır.',
        'Retell görüşmeyi duyar, yazıya döker ve sesi kaydeder. Aranan kişiye bu en başta söylenir.',
        'Yaver’in sunucusu, aramanın hemen ardından aramayı kaydıyla birlikte Retell’e sildirir. Retell, aramayla ilgili bazı temel bilgilerin kendisinde kaldığını belirtir.',
        'Retell ayrıca aramaları kendi amaçları için de kaydedebileceğini veya izleyebileceğini belirtir: kaliteyi denetlemek, güvenliği sağlamak ve hizmetlerini geliştirmek için.',
        'Retell’in şartlarına göre Retell, arama verilerini kişileri tanımlayan bilgilerden arındırıp başka verilerle birleştirdikten sonra hizmetlerini ve yapay zekâ modellerini geliştirmek için kullanabilir.',
      ],
    },
  },

  claude: {
    title: 'Claude, Anthropic’in yapay zekâsı',
    company:
      'Anthropic Ireland, Limited (Dublin, İrlanda) ve Anthropic, PBC (San Francisco, Kaliforniya, ABD)',
    terms:
      'Anthropic bu verileri yayıncı adına işler (GDPR md. 28) ve yapay zekâ modellerini bunlarla eğitemez. Verileri kural olarak 30 gün içinde siler. Yasa gerektirdiğinde ya da kullanım politikasının ihlallerine karşı önlem almak için daha uzun süre saklayabilir: Sistemleri bunları ihlal olarak işaretlerse metin iki yıla kadar, bu sistemlerin verdiği değerlendirme puanları ise yedi yıla kadar saklanır.',
    policy: 'Anthropic’in kurumsal müşteriler için sayfası',
    // There is no Turkish one: Anthropic sends Turkish readers to the English page.
    policyUrl:
      'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data',
  },

  hosting: {
    title: 'Barındırma (hosting) şirketi',
    does: 'Sunucu, bir barındırma (hosting) şirketinde çalışır. Bu şirket sunucunun verilerini yayıncı adına saklar (GDPR md. 28).',
  },

  abroad: {
    title: 'Verilerin ABD’de işlenmesi',
    intro:
      'Veriler AB’den ABD’ye ancak belirli koşullarla aktarılabilir. Burada bu koşullar şöyle karşılanır:',
    certified: (company, official, decision) =>
      html`${company}, AB-ABD Veri Gizliliği Çerçevesi (EU-U.S. Data Privacy Framework) kapsamında sertifikalıdır (${official}). Avrupa Komisyonu, sertifikalı şirketlerde verilerin yeterli düzeyde korunduğuna karar vermiştir (${decision}).`,
    list: 'resmî liste',
    decision: 'yeterlilik kararı',
    otherwiseClauses: (name) =>
      `Sertifikanın sona ermesi ihtimaline karşı ${name} ile yapılan sözleşme AB Standart Sözleşme Maddelerini de içerir.`,
    otherwiseRules: (text) =>
      html`Sertifika sona ererse bunun yerine Twilio’nun bütün şirketler grubu için geçerli olan bağlayıcı şirket kuralları (Binding Corporate Rules) uygulanır (GDPR md. 47, ${text}). Bunların geçerli olmadığı durumlarda Twilio ile yapılan sözleşme AB Standart Sözleşme Maddelerini içerir.`,
    retell: 'Retell’in veri işleme sözleşmesi AB Standart Sözleşme Maddelerini içerir.',
    anthropic:
      'Anthropic, verileri ABD’de saklar ve başka ülkelerde de işleyebilir. Bunun dayanağı, Anthropic ile yapılan sözleşmedeki AB Standart Sözleşme Maddeleridir.',
    clauses: (text) =>
      html`AB Standart Sözleşme Maddeleri, Avrupa Komisyonunun, verilerin AB dışındaki ülkelere aktarılması için kabul ettiği sözleşme hükümleridir (${text}).`,
    text: 'tam metin',
    contracts: (contracts) =>
      html`Sözleşme koşullarını internette okuyabilirsiniz: ${contracts}.`,
    copy: (mail) => html`Bir kopya da isteyebilirsiniz: ${mail}.`,
  },

  complaint: (germany, europe) =>
    html`Bir veri koruma denetim makamına da şikâyette bulunabilirsiniz (GDPR md. 77); örneğin yaşadığınız ya da çalıştığınız yerde veya yayıncının bulunduğu yerde. Adresler: ${germany}, ${europe}.`,
  germany: 'Almanya',
  europe: 'tüm AB ülkeleri',

  writing: {
    title: 'Yayıncıya yazarsanız',
    use: 'E-postanız yalnızca size yanıt vermek ve isteğinizi yerine getirmek için kullanılır. Konu veri koruma haklarınızsa hukuki dayanak GDPR md. 6/1-c’dir: Kanun, yayıncıyı yanıt vermekle yükümlü tutar. Uygulamanın kullanımıyla ilgili sorularda dayanak md. 6/1-b, diğer her şeyde md. 6/1-f’dir: size yanıt vermedeki meşru menfaat.',
    kept: 'E-posta, yayıncının kullandığı e-posta hizmetinde saklanır ve kanun daha uzun süre saklanmasını gerektirmedikçe en geç 12 ay sonra silinir.',
    google: (policy) =>
      html`Bu e-posta hizmeti Google’dır (Gmail). Google, e-postaları ABD’de de işleyebilir ve AB-ABD Veri Gizliliği Çerçevesi kapsamında sertifikalı olduğunu belirtir (${policy}).`,
    policy: 'Google’ın gizlilik politikası',
  },

  turkishLaw: {
    title: 'Türk veri koruma hukuku sizin için geçerliyse',
    users:
      'Verileriniz, uygulama üzerinden elektronik ortamda toplanır. 6698 sayılı Kişisel Verilerin Korunması Kanunu’na (KVKK) göre hukuki sebepler şunlardır: sözleşmenin ifası (KVKK md. 5/2-c), yayıncının meşru menfaati (md. 5/2-f) ve sağlığınızla ilgili bilgiler için açık rızanız (md. 6/3-a).',
    called:
      'Verileriniz elektronik ortamda toplanır: aramayı isteyen kişinin uygulamaya yazdıklarından ve telefon görüşmesinden. 6698 sayılı Kişisel Verilerin Korunması Kanunu’na (KVKK) göre hukuki sebep, veri sorumlusu olan yayıncının bu hizmeti sunmadaki meşru menfaatidir (KVKK md. 5/2-f).',
    rights:
      'Bu Kanun’un 11. maddesindeki haklara da sahipsiniz. Bunlar arasında şunlar vardır: verilerinizin işlenip işlenmediğini, hangi amaçla işlendiğini ve yurt içinde veya yurt dışında kimlere aktarıldığını öğrenme; verilerinizin düzeltilmesini veya silinmesini ve bunun, verileri alanlara bildirilmesini isteme; verilerinizin yalnızca otomatik sistemlerle analiz edilmesi sonucunda aleyhinize bir sonuç çıkmasına itiraz etme; verilerinizin kanuna aykırı işlenmesi nedeniyle zarara uğrarsanız zararınızın giderilmesini isteme.',
    how: (mail, authority) =>
      html`Önce ${mail} adresine yazın. Başvurunuza en geç 30 gün içinde yanıt verilmesi gerekir (KVKK md. 13). Başvurunuz reddedilirse, yanıtı yetersiz bulursanız ya da yanıt zamanında gelmezse Türkiye’deki veri koruma makamına, yani Kişisel Verileri Koruma Kuruluna (${authority}) şikâyette bulunabilirsiniz: yanıtı öğrendiğiniz günden itibaren 30 gün ve her hâlde başvurunuzdan itibaren 60 gün içinde (KVKK md. 14).`,
  },

  privacy: {
    intro:
      'Bu sayfa, Yaver uygulamasını bu sunucuyla kullandığınızda verilerinize ne olduğunu anlatır. Sunucuyu, uygulamanın yayıncısı bütün kullanıcılar için işletir.',
    ownServer:
      'Kendi Yaver sunucunuzu işletiyorsanız ve uygulamanız ona bağlıysa bu sayfa geçerli değildir.',

    short: {
      title: 'Kısaca',
      account:
        'Hesap açmanız gerekmez. Yaver sizden e-posta adresinizi, kendi telefon numaranızı ya da bir parola istemez.',
      letters: 'Mektup, mesaj ve formlar için metni Anthropic’in yapay zekâsı Claude alır.',
      usa: 'Bunun için veriler ABD’de işlenir.',
      keep: (days) =>
        `Biten görevler ${days} sonra silinir. Uygulamada verilerinizi istediğiniz zaman kendiniz de silebilirsiniz.`,
      noAds: 'Reklam ve takip yoktur; veriler satılmaz.',
    },

    who: {
      title: 'Kim sorumlu?',
      text: 'Verilerinizden Yaver’in yayıncısı sorumludur; AB’nin Genel Veri Koruma Tüzüğü’ne (GDPR) göre “veri sorumlusu” odur:',
    },

    stored: {
      title: 'Sunucu sizinle ilgili neleri saklar?',
      key: html`<strong>iPhone’unuzun anahtarı.</strong> Uygulamayı ilk kez kullandığınızda sunucu iPhone’unuza rastgele bir anahtar verir. Sunucuda bu anahtarın kendisi değil, yalnızca özet değeri (SHA-256) kalır; anahtar bu değerden geri hesaplanamaz. Ayrıca rastgele bir kullanıcı numarası, bu numaranın oluşturulduğu gün ve en son kullanıldığı gün saklanır.`,
      details: html`<strong>Bilgileriniz.</strong> Girdiğiniz ad (Yaver her aramanın başında bunu söyler), raporlarınızın dili ve aramalarınızın genellikle yapıldığı dil.`,
      tasks: html`<strong>Görevleriniz.</strong> İsteğiniz, aranacak numara, dil, kullanılan ad, durum, saatler ve süre, görüşmede söylenenler (metin olarak) ve rapor: bir özet, sizin yapmanız gerekenler ve bunların son tarihi. Ayrıca hatırlatmalarınız ve takip görevleriniz.`,
      letters: html`<strong>Mektuplar ve belgeler.</strong> Yazdığınız, yapıştırdığınız ya da taradığınız metin ve sizin için yazılan mektuplar, mesajlar ve form yanıtları.`,
      counts: html`<strong>Sayaçlar.</strong> Bugünkü ve bu ayki arama, arama denemesi ve mektup sayıları. Bu, masrafı ve kötüye kullanımı sınırlı tutar.`,
      blocked: html`<strong>Engellenen numaralar.</strong> Bir daha aranmaması gereken telefon numaralarının listesi, eklendikleri tarihle birlikte.`,
      log: html`<strong>Sunucu günlüğü (log).</strong> Günlükte kısa ve rastgele bir kullanıcı numarası, yalnızca ilk üç ve son iki karakteri görünen telefon numaraları, süreler ve hatalar bulunur. Adlar, istekler ve görüşmeler günlükte yer almaz.`,
      address: html`<strong>IP adresiniz.</strong> Bu, internet bağlantınızın adresidir. Sunucu bu adrese, iPhone’unuz anahtarını alırken ve siz her arama ya da yazı istediğinizde bakar. Onu en fazla 24 saat bellekte tutar; bunu yalnızca kimse topluca anahtar alamasın, arama yaptıramasın ya da yazı yazdıramasın diye yapar. Yaver bu adresi kalıcı olarak saklamaz ve hiçbir günlüğe yazmaz. Barındırma şirketi, bağlantıyı sağlamak için IP adreslerini işler.`,
    },

    iphone: {
      title: 'iPhone’unuzda ne kalır, Apple’a ne gider?',
      photos:
        'Mektup fotoğrafları: Uygulama, metni iPhone’da okur ve fotoğrafı hiçbir zaman göndermez. Yaver’in sunucusuna yalnızca metin gider; o da ancak siz görevi gönderdiğinizde.',
      draft:
        'Yazdığınız ya da bir fotoğraftan okunan, ama henüz göndermediğiniz metin, sonra devam edebilmeniz için iPhone’da kalır. Gönderdiğiniz metin ulaştığında ya da “Tüm verilerimi sil”i seçtiğinizde silinir.',
      translation: 'Görüşmelerin çevirisi iPhone’da yapılır.',
      speech:
        'Canlı çevirmen: iPhone’unuz dili kendisi tanıyabiliyorsa ses iPhone’da kalır. Tanıyamıyorsa iOS, sesi Apple’a gönderir ve çevirmen bunu size bildirir.',
      notOurs: 'Çeviriler ve ses, Yaver’in sunucusundan geçmez.',
      apple: (policy) =>
        html`Uygulamayı Apple’ın App Store’undan indirirsiniz. Apple’ın verilerle ne yaptığı şurada yazar: ${policy}.`,
      policy: 'Apple’ın gizlilik politikası',
      policyUrl: 'https://www.apple.com/legal/privacy/tr/',
      crashes:
        'Apple, uygulamayla ilgili çökme raporlarını ve istatistikleri yayıncıya yalnızca iPhone’unuzda buna izin verirseniz (Ayarlar → Gizlilik ve Güvenlik → Analizler ve İyileştirmeler → Geliştiricilerle Paylaş) ve yalnızca sizi tanımlamayan bir biçimde iletir. Bir test sürümünü TestFlight üzerinden denerseniz yayıncı çökme raporlarını her zaman alır; iPhone modelinizi ve gönderdiğiniz geri bildirimleri de – e-postayla davet edildiyseniz adınız ve e-posta adresinizle birlikte. Bu, hataların bulunup düzeltilmesine yarar (GDPR md. 6/1-f).',
      help: (policy) =>
        html`Uygulamadaki “Yardım ve iletişim” ve “Bu sonuçla ilgili bir sorun bildir”, tarayıcınızda GitHub, Inc. (ABD) sayfalarını açar. GitHub bu sırada IP adresinizi işler (${policy}).`,
      githubPolicy: 'GitHub’ın gizlilik bildirimi',
    },

    purposes: {
      title: 'Hangi amaçla ve hangi hukuki dayanakla?',
      service:
        'Yaver’den istediğiniz şeyi yapmak için: GDPR md. 6/1-b (sözleşmenin yerine getirilmesi).',
      health:
        'Yaver’e gönderdiklerinizden sağlığınızla ilgili bir şey anlaşılıyorsa: açık rızanız, GDPR md. 9/2-a. Bu konuda ayrıntılı bilgi bir sonraki bölümdedir.',
      protection:
        'Arama ve mektup sayısındaki üst sınırlar, kötüye kullanıma karşı koruma, sunucu günlüğü ve engellenen numaralar listesi için: GDPR md. 6/1-f. Meşru menfaat şudur: hizmetin kötüye kullanılmaması, masraflarının karşılanabilir kalması ve aranmak istemeyen hiç kimseyi rahatsız etmemesi.',
      needed:
        'Yaver’in arama yapabilmesi için adınızı, aranacak numarayı ve aramanın konusunu bilmesi gerekir. Bunlar olmadan arama yapılamaz.',
      neededToWrite:
        'Mektup, mesaj ve formlar için Yaver’in metni ya da ne yazılacağını bilmesi gerekir.',
      voluntary:
        'Bu bilgileri ve izninizi vermek zorunda değilsiniz; ancak vermezseniz Yaver istediğiniz şeyi yapamaz.',
      check:
        'Claude, her aramadan önce Yaver’in bu aramayı yapıp yapamayacağını kontrol eder: Acil durum, taciz ve reklam aramaları yapılmaz. Bu kontrol yalnızca Yaver’in bu aramayı yapıp yapmayacağını belirler.',
    },

    health: {
      title: 'Sağlık bilgileri ve izniniz',
      why: 'Bir istekten çoğu zaman sağlığınızla ilgili bir şey anlaşılır; örneğin doktor randevusuna ihtiyacınız olduğunda. Yasa bu tür bilgileri özel olarak korur. Bu yüzden uygulama, bir isteğinizi ilk kez göndermeden önce izninizi ister (“Verileriniz ve yapay zekâ hizmetleri”). Bu izinle, sağlığınızla ilgili bilgilerin işlenmesi için de açık rıza vermiş olursunuz.',
      withdraw: (mail) =>
        html`İzninizi uygulamada istediğiniz zaman geri alabilirsiniz: Ayarlar → Verileriniz → “İzni geri al”. Bu, o andan itibaren geçerlidir; daha önce yapılanlar hukuka uygun kalır (GDPR md. 7/3). Daha önce saklananları, aşağıda anlatıldığı gibi hemen kendiniz silebilir ya da yayıncının silmesi için ${mail} adresine yazabilirsiniz (GDPR md. 17/1-b).`,
    },

    recipients: {
      title: 'Kim hangi verileri alır?',
      person: 'Aranan kişi',
      personHears:
        'Adınızı ve aramanın konusunu duyar. Sizin numaranızı hiçbir zaman görmez; Yaver’in numarasını görür.',
      others: 'Başka hiç kimse',
      nobody:
        'Kanun yayıncıyı buna mecbur tutmadıkça Yaver, verilerinizi bu sayfada belirtilenlerden başka hiç kimseye vermez. Reklam, takip ve kullanım analizi yoktur; veriler satılmaz.',
    },

    claude: {
      check:
        'Claude, aramadan önce isteğinizi ve adınızı alır ve Yaver’in bu aramayı yapıp yapamayacağını kontrol eder.',
      call: 'Arama sürdükçe görüşmenin metnini de alır; çünkü Yaver’in ne söyleyeceğine Claude karar verir. Ardından raporunuzu yazar.',
      report:
        'Aramadan sonra görüşmenin metnini alır ve raporunuzu yazar. Görüşmenin kendisine katılmaz.',
      simulated:
        'Claude, simüle edilen bir aramanın raporunu da yazabilir. Bunun için isteğinizi, adınızı ve örnek görüşmenin metnini alır.',
      letters:
        'Bir mektubun ya da belgenin açıklanmasını veya bir mektup, mesaj ya da form yanıtı yazılmasını istediğinizde Claude metni, isteğinizi ve imza için adınızı alır. Mektuplarda çoğu zaman özel bilgiler bulunur; örneğin sağlığınız, mali durumunuz ya da oturma izniniz hakkında. Bir mektubu göndermeden önce Anthropic’in onu işlemesini kabul edip etmediğinize karar verin.',
    },

    keep: {
      title: 'Veriler ne kadar süre saklanır?',
      tasks: (days) =>
        `Biten görevler, görüşmenin metni ve raporla birlikte ${days} sonra otomatik olarak silinir. Belirli bir gün için kurduğunuz hatırlatmalarda bu süre o günden itibaren sayılır. Listenize eklediğiniz diğer her şey, siz silene kadar, ama en fazla bir yıl kalır.`,
      account:
        'Kullanıcı numaranız, adınız ve ayarlarınız, uygulamayı bir yıl boyunca kullanmadığınızda silinir.',
      counts: 'Sayaçlarınız, ait oldukları gün ya da ay bitince silinir.',
      again:
        'Sunucu, bir aramadan sonra aranan numarayı kullanıcı numaranızla birlikte 24 saat bellekte tutar; aramayı silseniz bile. Böylece hiç kimsenin tekrar tekrar aranmamasını sağlar.',
      copies: 'Silinen veriler, en geç 8 gün sonra yedek kopyalardan da silinir.',
      blocked:
        'Engellenen numaralar listesi, hizmet var olduğu sürece kalır. Listenin amacı budur.',
    },

    remove: {
      title: 'Verilerinizi kendiniz silebilirsiniz',
      how: 'Uygulamada tek bir görevi (“Bu görevi sil”) ya da her şeyi birden silebilirsiniz: Ayarlar → Verileriniz → “Tüm verilerimi sil”.',
      rest: 'Bundan sonra sunucuda rastgele kullanıcı numarası (oluşturulduğu ve son kullanıldığı günlerle birlikte), anahtarın özet değeri ve bugüne ve bu aya ait sayaçlar, ay bitene kadar kalır. Aksi hâlde silme yoluyla aylık sınır aşılabilirdi. Uygulamayı bundan sonra yeniden açarsanız kullanıcı numarası ve özet değeri, uygulamayı kullandığınız sürece kalır. Bellekteki numara, sunucu günlüğü ve yedek kopyalar için yukarıdaki süreler geçerlidir.',
      elsewhere:
        'Telefon hizmeti ve Anthropic, kendilerinde saklanan verileri kendi sürelerine göre siler.',
      atAnthropic: 'Anthropic, kendisinde saklanan verileri kendi sürelerine göre siler.',
      app: 'iPhone’unuzdan yalnızca uygulamayı kaldırırsanız verileriniz, yukarıdaki süreler dolana kadar sunucuda kalır. Bu yüzden önce verilerinizi uygulamada silin.',
    },

    rights: {
      title: 'Haklarınız',
      intro: 'Şu haklara sahipsiniz:',
      list: [
        'hakkınızda neyin saklandığını öğrenme ve bunun bir kopyasını alma (GDPR md. 15);',
        'yanlış bilgilerin düzeltilmesini isteme (md. 16);',
        'verilerinizin silinmesini isteme (md. 17);',
        'verilerinizin işlenmesinin kısıtlanmasını isteme (md. 18);',
        'verilerinizi yaygın kullanılan, makine tarafından okunabilir bir biçimde alma ya da bunların başka birine aktarılmasını isteme (veri taşınabilirliği, md. 20);',
        'rızanızı (uygulamada: “izin”) istediğiniz zaman, ileriye yönelik olarak geri alma (md. 7/3).',
      ],
      how: (mail) =>
        html`Bunların birçoğunu uygulamada kendiniz yapabilirsiniz. Diğer her şey için ${mail} adresine yazın. Hesap olmadığından, verilerinizin bulunabilmesi için lütfen kullanıcı numaranızı da yazın. Uygulama bu numarayı Ayarlar → Verileriniz bölümünde gösterir.`,
      object: (mail) =>
        html`Verilerinizin GDPR md. 6/1-f’ye dayanan her türlü işlenmesine, özel durumunuzdan kaynaklanan nedenlerle istediğiniz zaman itiraz edebilirsiniz (GDPR md. 21). Bu; üst sınırları, kötüye kullanıma karşı korumayı, sunucu günlüğünü, engellenen numaralar listesini ve bu web sayfalarını kapsar. ${mail} adresine yazın.`,
    },

    others: {
      title: 'Yaver’in sizin adınıza telefon ettiği kişiler',
      text: (page) => html`Onların da hakları vardır. Onlar için nelerin geçerli olduğu “${page}” sayfasında yazar.`,
    },
    adults: {
      title: 'Yalnızca yetişkinler için',
      text: 'Yaver yalnızca yetişkinler içindir; en az 18 yaşında olmanız gerekir.',
    },
    web: {
      title: 'Bu web sayfaları',
      text: 'Bu sayfalar çerez kullanmaz, program kodu çalıştırmaz ve başka sunuculardan hiçbir şey yüklemez. Barındırma şirketi IP adresinizi işler; aksi hâlde sayfa cihazınıza gönderilemezdi. Hukuki dayanak GDPR md. 6/1-f’dir: Meşru menfaat, bu sayfaların size gösterilebilmesidir.',
    },
    changes: {
      title: 'Değişiklikler',
      text: 'Yaver’in verilerle yaptıkları değiştiğinde bu sayfa güncellenir ve en üstteki tarih değişir.',
    },
  },

  called: {
    intro:
      'Yaver, bir yapay zekâ asistanıdır: yerel dili iyi konuşamayan kişilerin yerine telefon eden bir uygulama. Yaver sizi aradıysa uygulamayı kullanan biri tam olarak bu aramanın yapılmasını istemiştir; örneğin sizden bir randevu almak için. Bu sayfa kimin sorumlu olduğunu, verilerinize ne olduğunu ve yeni aramaları nasıl önleyebileceğinizi anlatır.',
    introSimulated:
      'Yaver, bir yapay zekâ asistanıdır: yerel dili iyi konuşamayan kişilerin yerine telefon eden bir uygulama. Bu sayfa kimin sorumlu olduğunu, verilerinize ne olduğunu ve sizin ne yapabileceğinizi anlatır.',
    butCalled: (mail) =>
      html`Yine de kendini Yaver olarak tanıtan biri sizi aradı mı? Lütfen bu aramayı günü ve saatiyle birlikte ${mail} adresine bildirin.`,

    stop: (mail) =>
      html`<strong>Artık böyle aramalar almak istemiyor musunuz?</strong> Bunu arama sırasında söylemeniz yeterlidir: Yaver aramayı bitirir ve numaranızı engellenen numaralar listesine alır. Ya da ${mail} adresine yazıp numaranızı belirtin. Bundan sonra bu sunucuyu kullanan hiç kimse numaranızı bir daha aratamaz. Bir neden belirtmeniz gerekmez.`,
    stopInWriting: (mail) =>
      html`<strong>Yaver’in sizi aramasını istemiyor musunuz?</strong> ${mail} adresine yazıp numaranızı belirtin. Numaranız engellenen numaralar listesine alınır ve bu sunucuyu kullanan hiç kimse onu aratamaz. Bir neden belirtmeniz gerekmez.`,
    object:
      'Özel durumunuzdan kaynaklanan nedenlerle, verilerinizin diğer her türlü işlenmesine de istediğiniz zaman itiraz edebilirsiniz (AB’nin Genel Veri Koruma Tüzüğü, GDPR, md. 21). Aynı adrese yazın.',

    who: {
      title: 'Sizi kim aradı?',
      text: 'Bir yapay zekâ olan Yaver, uygulamayı kullanan bir kişi adına aradı. Yaver bu kişinin adını aramanın başında söyler. Gördüğünüz numara bu kişiye değil, Yaver’e aittir.',
      responsibleTitle: 'Kim sorumlu?',
      responsible: 'Yaver’in yaptıklarından ve verilerinizden Yaver’in yayıncısı sorumludur:',
    },

    when: {
      title: 'Yaver ne zaman arar?',
      asked:
        'Yalnızca uygulamayı kullanan biri tam olarak bu aramanın yapılmasını istediğinde arar. Kendiliğinden hiçbir zaman aramaz.',
      noAds: 'Reklam için hiçbir zaman aramaz.',
      hours: (from, to) =>
        `Numaranın ait olduğu ülkenin saatine göre yalnızca ${from}.00 ile ${to}.00 arasında arar.`,
      often: 'Bir numaranın günde kaç kez aranabileceği sınırlıdır; bu sınırda bütün kullanıcıların aramaları birlikte sayılır.',
      countries: (codes) => `Yalnızca ${codes} ile başlayan numaraları arar.`,
      report: (mail) =>
        html`Yaver’den gelen bir arama size reklam ya da dolandırıcılık gibi mi geldi? Lütfen günü ve saatiyle birlikte ${mail} adresine bildirin.`,
    },

    start: {
      title: 'Telefonda ne duyarsınız?',
      text: (announced) =>
        `Yaver önce bir yapay zekânın konuştuğunu ve kimin adına aradığını söyler. Ardından şu cümle gelir: “${announced}”`,
      goodbye:
        'Yaver, vedalaşmadan önce size itiraz hakkınızı bildirir ve ayrıntıları okuyabileceğiniz internet adresini söyler.',
      end: 'Aramayı istediğiniz an, bir neden belirtmeden bitirebilirsiniz.',
      noAnswer: 'Yaver’i geri arayamazsınız: Aramanın geldiği numarada telefonu kimse açmaz.',
    },

    data: {
      title: 'Hangi veriler söz konusu?',
      number:
        'Telefon numaranız. Numara, aramayı isteyen kişiden gelir; bu kişinin konu hakkında yazdığı her şey de öyle.',
      words: 'Görüşmede söyledikleriniz (metin olarak) ve söylerseniz adınız.',
      recording:
        'Aramanın ses kaydı. Kaydı telefon hizmeti yapar; Yaver’in sunucusu onu aramanın hemen ardından orada sildirir.',
      times: 'Aramanın tarihi, saati ve süresi.',
      report: 'Aramayı isteyen kişi için bunlara dayanarak yazılan rapor.',
      log: 'Sunucu günlüğünde: numaranızın ilk üç ve son iki karakteri, aramanın saati ve süresiyle birlikte.',
      simulated:
        'Uygulamayı kullanan biri telefon numaranızı girer ya da sizin hakkınızda bir şey yazarsa bunlar, hiçbir telefon çalmasa da onun göreviyle birlikte saklanır. Bu bilgiler o kişiden gelir.',
      logSimulated:
        'Bu durumda sunucu günlüğünde numaranızın ilk üç ve son iki karakteri görünür.',
    },

    purpose: {
      title: 'Hangi amaçla ve hangi hukuki dayanakla?',
      text: 'Aramayı isteyen kişinin işini halletmek ve ona sonucu bildirmek için. Hukuki dayanak GDPR md. 6/1-f’dir: Meşru menfaat, bu kişinin işinin halledilmesi ve yayıncının bu hizmeti sunabilmesidir.',
      simulated:
        'Uygulamayı kullanan bir kişinin istediğini yapmak için; şu anda yalnızca simülasyon olarak. Hukuki dayanak GDPR md. 6/1-f’dir: Meşru menfaat, bu kişinin istediğinin yapılması ve yayıncının bu hizmeti sunabilmesidir.',
      blocked:
        'Numaranız engellenen numaralar listesindeyse eklendiği tarihle birlikte orada kalır; böylece kimse onu aratamaz. Bu da GDPR md. 6/1-f’ye dayanır: Meşru menfaat, aranmak istemeyen hiç kimsenin aranmamasıdır.',
      log: 'Sunucu günlüğü, hataların ve kötüye kullanımın bulunmasına yarar. Bu da GDPR md. 6/1-f’ye dayanır: Meşru menfaat, hizmetin düzgün çalışması ve kötüye kullanılmamasıdır.',
    },

    recipients: {
      title: 'Bu verileri kim alır?',
      user: 'Aramayı isteyen kişi',
      userReads: 'Görüşmenin metnini okuyabilir ve raporu alır.',
      userSimulated: 'Uygulamayı kullanan kişi',
      userKeeps: 'Kendi yazdıklarını ve simüle edilen aramanın raporunu görür.',
      nobody:
        'Kanun yayıncıyı buna mecbur tutmadıkça Yaver, verilerinizi bu sayfada belirtilenlerden başka hiç kimseye vermez. Veriler satılmaz ve reklam için kullanılmaz.',
    },

    claude: {
      call: 'Claude, aramadan önce bu aramanın yapılıp yapılamayacağını kontrol eder. Arama sürdükçe görüşmenin metnini alır; çünkü Yaver’in ne söyleyeceğine Claude karar verir. Ardından raporu yazar. Bunun için isteği ve aramayı isteyen kişinin adını da alır.',
      report:
        'Claude, aramadan önce bu aramanın yapılıp yapılamayacağını kontrol eder. Aramadan sonra görüşmenin metnini alır ve raporu yazar. Bunun için isteği ve aramayı isteyen kişinin adını da alır. Görüşmenin kendisine katılmaz.',
      simulated:
        'Claude, simüle edilen bir aramanın raporunu yazabilir. Bunun için isteği, isteği yazan kişinin adını ve örnek görüşmenin metnini alır.',
    },

    keep: {
      title: 'Veriler ne kadar süre saklanır?',
      call: (days) =>
        `Aramayla ilgili her şey: aramayı isteyen kişi görevi uygulamada tuttuğu sürece, ama görev bittikten sonra en fazla ${days}.`,
      simulated: (days) =>
        `Bir görevle birlikte saklananlar: uygulamayı kullanan kişi görevi tuttuğu sürece, ama görev bittikten sonra en fazla ${days}.`,
      notes: (days) =>
        `Bu kişi bunlardan bir şeyi listesine eklerse bu not, kendisi silene kadar, ama en fazla bir yıl kalır. Belirli bir gün için kurulan bir hatırlatma ise o günden ${days} sonra silinir.`,
      again:
        'Sunucunun belleğindeki numaranız: bir aramadan sonra 24 saat, arama silinse bile. Sunucu böylece hiç kimsenin tekrar tekrar aranmamasını sağlar.',
      copies: 'Yedek kopyalarda: en fazla 8 gün daha.',
      blocked: (mail) =>
        html`Engellenen numaralar listesindeki numaranız: hizmet var olduğu sürece. Listenin amacı budur. Listeden çıkmak isterseniz ${mail} adresine yazın.`,
    },

    rights: {
      title: 'Haklarınız',
      text: 'Hakkınızda neyin saklandığını öğrenme ve bunun bir kopyasını alma (GDPR md. 15), yanlış bilgilerin düzeltilmesini (md. 16), verilerinizin silinmesini (md. 17) ve işlenmesinin kısıtlanmasını (md. 18) isteme hakkınız vardır. İtiraz hakkınız bu sayfanın başında anlatılır.',
      how: (mail) =>
        html`${mail} adresine yazın. Lütfen telefon numaranızı belirtin; arandıysanız aramanın bulunabilmesi için yaklaşık olarak ne zaman arandığınızı da yazın.`,
    },
  },
};

const WORDS: Record<Language, Words> = { de: DE, en: EN, tr: TR };
