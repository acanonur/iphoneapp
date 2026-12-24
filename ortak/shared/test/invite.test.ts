import { describe, expect, it } from 'vitest';
import {
  buildInviteLink,
  buildInviteMessage,
  buildJoinLink,
  normaliseInviteCode,
  normaliseServerUrl,
  parseJoinInput,
} from '../src/invite.js';

describe('normaliseInviteCode', () => {
  it('accepts the form the app displays', () => {
    expect(normaliseInviteCode('ABCD-2345')).toBe('ABCD-2345');
  });

  it('forgives how people actually retype it', () => {
    expect(normaliseInviteCode('abcd2345')).toBe('ABCD-2345');
    expect(normaliseInviteCode('  abcd - 2345 ')).toBe('ABCD-2345');
    expect(normaliseInviteCode('ABCD—2345')).toBe('ABCD-2345'); // em dash from autocorrect
  });

  it('rejects anything that is not a whole code', () => {
    expect(normaliseInviteCode('ABCD')).toBeNull();
    expect(normaliseInviteCode('')).toBeNull();
    expect(normaliseInviteCode('ABCD-23456')).toBeNull();
    // 0, O, 1 and I are not in the alphabet, so a code full of them is not one.
    expect(normaliseInviteCode('0O1I0O1I')).toBeNull();
  });
});

describe('normaliseServerUrl', () => {
  it('drops trailing slashes but keeps a path prefix', () => {
    expect(normaliseServerUrl('https://ortak.example.com/')).toBe('https://ortak.example.com');
    expect(normaliseServerUrl('  http://192.168.2.56:8788  ')).toBe('http://192.168.2.56:8788');
    // A server behind a reverse proxy can live under a prefix; losing it would
    // point every request at the wrong place.
    expect(normaliseServerUrl('https://example.com/ortak/')).toBe('https://example.com/ortak');
  });

  it('assumes http when no scheme is given, which is the home-network case', () => {
    expect(normaliseServerUrl('192.168.2.56:8788')).toBe('http://192.168.2.56:8788');
  });

  it('returns null for nothing usable', () => {
    expect(normaliseServerUrl('')).toBeNull();
    expect(normaliseServerUrl('   ')).toBeNull();
  });
});

describe('join links', () => {
  const invite = { serverUrl: 'http://192.168.2.56:8788', inviteCode: 'ABCD-2345', page: false };

  it('round-trips through a link', () => {
    expect(parseJoinInput(buildJoinLink(invite))).toEqual({
      inviteCode: 'ABCD-2345',
      serverUrl: 'http://192.168.2.56:8788',
    });
  });

  it('survives being pasted inside a whole forwarded message', () => {
    const message = buildInviteMessage({ ...invite, spaceName: 'Ev', invitedBy: 'Ada' });
    expect(message).toContain('Join Ev on Mandalina');
    expect(message).toContain('Ada invited you');
    expect(parseJoinInput(message)).toEqual({
      inviteCode: 'ABCD-2345',
      serverUrl: 'http://192.168.2.56:8788',
    });
  });

  it('finds the link even with chat noise around it', () => {
    const pasted = `hey!! join this ${buildJoinLink(invite)} ok? 😀`;
    expect(parseJoinInput(pasted)).toEqual({
      inviteCode: 'ABCD-2345',
      serverUrl: 'http://192.168.2.56:8788',
    });
  });

  it('encodes the server so a port or path cannot break the query', () => {
    const link = buildJoinLink(invite);
    expect(link).toContain('server=http%3A%2F%2F192.168.2.56%3A8788');
    expect(link.split('?')[1]!.split('&')).toHaveLength(2);
  });
});

describe('invite pages', () => {
  const invite = { serverUrl: 'https://mandalina.example.com/', inviteCode: 'abcd2345' };

  it('sends a link that a chat app will make tappable', () => {
    expect(buildInviteLink(invite)).toBe('https://mandalina.example.com/j/ABCD-2345');
    const message = buildInviteMessage({ ...invite, spaceName: 'Home' });
    expect(message).toContain('https://mandalina.example.com/j/ABCD-2345');
    expect(message).not.toContain('ortak://');
  });

  it('is understood when pasted, on its own or inside a message', () => {
    const expected = { inviteCode: 'ABCD-2345', serverUrl: 'https://mandalina.example.com' };
    expect(parseJoinInput(buildInviteLink(invite))).toEqual(expected);
    expect(parseJoinInput(buildInviteMessage({ ...invite, spaceName: 'Home', invitedBy: 'Ada' }))).toEqual(expected);
    expect(parseJoinInput(`look: ${buildInviteLink(invite)}, ok?`)).toEqual(expected);
  });

  it('is not misled by a project or a person whose name could be a code', () => {
    for (const page of [true, false]) {
      for (const [spaceName, invitedBy] of [['TEAM-BERG', 'Ada'], ['Haus-2627', 'Ada'], ['Home', 'JEAN-MARC'], ['MATH-CS24', 'PETE-JANE']]) {
        const message = buildInviteMessage({ ...invite, page, spaceName, invitedBy });
        expect(parseJoinInput(message), message).toEqual({ inviteCode: 'ABCD-2345', serverUrl: 'https://mandalina.example.com' });
      }
    }
  });

  it('keeps a path in front of the page', () => {
    const link = buildInviteLink({ serverUrl: 'https://example.com/ortak', inviteCode: 'ABCD-2345' });
    expect(parseJoinInput(link).serverUrl).toBe('https://example.com/ortak');
  });

  it('tells nobody to type a code that would lead them to another server', () => {
    for (const page of [true, false]) {
      const typed = buildInviteMessage({ ...invite, page });
      const linked = buildInviteMessage({ ...invite, page, byHand: false });
      expect(typed).toMatch(/type (the code by hand: )?ABCD-2345/);
      expect(linked).not.toContain('type');
      expect(parseJoinInput(linked)).toEqual(parseJoinInput(typed));
    }
  });

  it('falls back to the app link for a server without the page', () => {
    const message = buildInviteMessage({ ...invite, page: false });
    expect(message).toContain('ortak://join?code=ABCD-2345');
    expect(message).not.toContain('/j/');
    expect(parseJoinInput(message).inviteCode).toBe('ABCD-2345');
  });
});

describe('parseJoinInput on bare text', () => {
  it('takes a bare code, with no server', () => {
    expect(parseJoinInput('abcd2345')).toEqual({ inviteCode: 'ABCD-2345', serverUrl: null });
  });

  it('does not mistake a paragraph for a code', () => {
    const paragraph =
      'Hey, can you add me to the shopping list thing you were talking about yesterday?';
    expect(parseJoinInput(paragraph)).toEqual({ inviteCode: null, serverUrl: null });
  });

  it('takes it however it is spaced out, and with a full stop after it', () => {
    for (const typed of ['fgeg 82cf', 'F G E G 8 2 C F', 'FG EG 82 CF', 'FGEG - 82CF', 'FGEG–82CF', '“fgeg82cf”.', 'XWVU YZAB']) {
      expect(parseJoinInput(typed).inviteCode, typed).toMatch(/^(FGEG-82CF|XWVU-YZAB)$/);
    }
  });

  it('does not make one out of a few words, a longer number or a code with something missing', () => {
    for (const typed of ['how are you all', 'the party', 'party at 8', 'FGEG-82C', 'FGEG-82CFX', '0234 5678', 'FGEG-8OCF']) {
      expect(parseJoinInput(typed).inviteCode, typed).toBeNull();
    }
  });

  it('returns nulls for empty input', () => {
    expect(parseJoinInput('   ')).toEqual({ inviteCode: null, serverUrl: null });
  });

  it('keeps the server from a link whose code is unusable', () => {
    const broken = 'ortak://join?code=XX&server=https%3A%2F%2Fortak.example.com';
    expect(parseJoinInput(broken)).toEqual({
      inviteCode: null,
      serverUrl: 'https://ortak.example.com',
    });
  });
});

describe('parseJoinInput on a message somebody wrote by hand', () => {
  const read = (text: string) => parseJoinInput(text).inviteCode;

  it('finds the code in it', () => {
    for (const text of [
      'the code is FGEG-82CF',
      'Code: FGEG-82CF',
      'Code:fgeg-82cf.',
      'Hey! Here is the code for our home app: FGEG-82CF 😊',
      'Hier der Code: fgeg-82cf, bis gleich',
      '[22/12, 10:05] Ada: \u200eFGEG-82CF',
      'It is “FGEG-82CF”.',
      '*FGEG-82CF* or _FGEG-82CF_, both are the same',
      'type FGEG–82CF', // a dash as a phone corrects it
      'type FGEG\u201182CF',
      'Or open Mandalina, choose “Join with an invite” and type FGEG-82CF',
      'Join Home on Mandalina, as we said on 22-24 December.\n\nFGEG-82CF\n\nAda',
    ]) {
      expect(read(text), text).toBe('FGEG-82CF');
    }
    // Without a digit in it, and that also in a script that has no capitals.
    for (const text of ['the code is FGEG-XWCF', 'الرمز FGEG-XWCF']) expect(read(text), text).toBe('FGEG-XWCF');
  });

  it('takes none when there are two in it', () => {
    const link = 'https://mandalina.example.com/j/FGEG-82CF';
    for (const text of ['FGEG-82CF or ABCD-2345', `${link}\nno, wait, ABCD-2345`, `${link} https://mandalina.example.com/j/ABCD-2345`]) {
      expect(parseJoinInput(text), text).toEqual({ inviteCode: null, serverUrl: null, several: true });
    }
    expect(read(`${link} (that is fgeg-82cf)`)).toBe('FGEG-82CF');
  });

  it('is not misled by an ordinary sentence', () => {
    for (const text of [
      'A long-term plan for a well-kept flat, with a hand-made table and a back-seat.',
      'Hand-made, and rent-free at that',
      'WE HAVE A HAND-MADE TABLE',
      'We are away 22nd-24th and back for the 25th-anniversary party',
      'It takes 3hrs-4hrs, 25km-35km a day, and the train is the 6h45-7h55',
      'Tonight we watch S3E4-S3E6',
      'Ring 2345-6789 or 0171-2345-6789',
      'The key is ABCD-2345-EFGH-6789',
      'The file is IMG_ABCD-2345.jpg, on example.com/files/ABCD-2345 or from abcd-2345@example.com',
      'https://example.com/watch?v=ABCD-2345',
      'code FGEG-82CFX',
    ]) {
      expect(parseJoinInput(text), text).toEqual({ inviteCode: null, serverUrl: null });
    }
  });

  it('is not misled by the address of something else', () => {
    // A video call: ten or eleven digits, and dropping the noughts and ones would leave eight.
    expect(read('https://zoom.example.com/j/84731056209?pwd=x')).toBeNull();
    expect(read('https://example.com/j/how-are-you-all')).toBeNull();
  });
});
