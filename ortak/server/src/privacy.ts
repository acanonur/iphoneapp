/**
 * The privacy policy.
 *
 * Written to be read, and to be true of the code: when what the app keeps or
 * sends changes, this changes with it, and so does the date.
 */

import { escapeHtml, mailTo, page, type Contact } from './pages.js';

const LAST_CHANGED = '22 December 2026';

export interface PrivacyFacts {
  contact: Contact;
  /** Where shared projects are kept: one or more whole sentences, as plain text. */
  whereKept: string;
  /** What is written down about requests, in whole sentences. */
  logs: string;
  /** Whether chats imported into a shared project are kept there too. */
  keepsChats: boolean;
  /** How long backups outlive what was deleted, as a whole sentence. */
  backups: string;
}

export function privacyPage({ contact, whereKept, logs, keepsChats, backups }: PrivacyFacts): string {
  const writeToUs = contact.email ? `write to ${mailTo(contact.email)}` : 'ask the person who runs this server';
  const responsible = [contact.name && escapeHtml(contact.name), contact.email && mailTo(contact.email)]
    .filter(Boolean)
    .join(', ');

  return page(
    'Privacy policy – Mandalina',
    'Privacy policy',
    `<p>Last changed on ${LAST_CHANGED}</p>

<p><strong>In short:</strong> what you write in Mandalina stays on your phone, unless you share it. What you share can be seen by the people you share it with. There is no account, no advertising and no tracking.</p>

<h2>What stays on your phone</h2>
<p>Everything under Personal, and every project you have not invited anyone to. If your phone makes backups of itself, it is part of those. We never receive it. The one exception: if you show others when you are busy, they see that you are busy at the time of a plan that Mandalina has copied into that calendar from another project, but not what it is.</p>
<p>If you let Mandalina use your calendar or reminders, it reads and writes them on the phone.</p>
<p>${
      keepsChats
        ? 'Chats you import into Personal stay on the phone too. Chats you import into a shared project are kept with that project, and everyone in it can read them.'
        : 'Chats you import stay on the phone too, even when the project is shared.'
    }</p>
<p>When you save a link, your phone opens that page once to show its title and a short description. The website sees that visit like any other.</p>

<h2>What a shared project sends</h2>
<p>When you invite someone to a project, or join one, the project is also kept online, so that everyone in it sees the same thing. That is:</p>
<ul>
<li>the name you give yourself, and the name of the project;</li>
<li>what is in the project, such as plans, to-dos, shopping, notes, links and expenses, with who added it, when it was last changed, and whether anyone else has changed it;</li>
<li>the times at which you are busy, if you turn that on for calendars you choose. What the appointments are called goes along only if you turn that on as well, and never for a plan that Mandalina has copied there from another project.</li>
</ul>
<p>While you have the shopping list open, the others see that you are shopping. That is not kept.</p>
<p>We do not ask for your e-mail address, your phone number, your contacts or where you are. What you share is used to show it to the people in the project, and for nothing else. It is not sold, and nobody uses it for advertising.</p>

<h2>Where it is kept</h2>
<p>${escapeHtml(whereKept)}</p>
<p>It is not end-to-end encrypted. Whoever runs the service could look at it, but does so only if you ask for help that needs it, or if the law demands it.</p>
<p>Your phone’s network address is used only to answer it and to fend off abuse. ${escapeHtml(logs)}</p>

<h2>Who can see a shared project</h2>
<p>Everyone in it, and nobody else. Anyone who has the invite code can join, so send it only to people you want there. A new code, which anyone in the project can make, puts the old one out of use.</p>

<h2 id="delete">How to delete it</h2>
<ul>
<li>Leave the project: in Mandalina, open the project’s settings and choose <strong>Leave this project</strong>. Your name comes off the list of people, and your busy times are deleted, at once. You decide whether everything else you added is deleted with them. What others have worked on as well stays as it is, such as a note you both wrote in, or a chore of yours that they ticked off. So does a ledger of shared expenses that others have entered or changed something in: it stays complete, with your name next to what you paid and what you owe, because they still need it to settle up.</li>
<li>When the last person leaves, the whole project is deleted.</li>
<li>When something in a project is deleted, what it said is deleted here too. With a ledger goes everything that is in it.</li>
<li>No longer have the phone? Someone else in the project can take you out in its settings. If there is nobody else, ${writeToUs} and include the invite code.</li>
<li>What was never shared is gone when you delete the app from your phone, except for what you had it copy into your phone’s calendar or Reminders.</li>
</ul>
<p>${escapeHtml(backups)}</p>
<p>A shared project is kept for as long as somebody is in it. What you delete also goes from the other people’s phones, the next time they are online, unless they have changed it since. What somebody has copied elsewhere, or kept from a project they are no longer in, is out of our hands.</p>

<h2>Your rights</h2>
<p>We keep a shared project because you asked us to, by sharing it. You can ask what is kept about you, get a copy of it, and have it corrected or deleted: ${writeToUs}. If you think we are getting it wrong, you can also complain to your data protection authority.</p>

<h2>When this changes</h2>
<p>The new text will be here, with a new date at the top.</p>

<h2>Who is responsible</h2>
<p>${responsible || 'The person who runs this server.'}</p>`,
  );
}
