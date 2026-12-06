import { describe, expect, it } from 'vitest';
import { normalizeTwitchChannel, parseIrcLine, twitchPrivmsgToChat, unescapeTag } from '../../src/chat/irc';
import { parseYouTubeVideoId } from '../../src/chat/YouTubeChat';

const PRIVMSG =
  '@badge-info=subscriber/8;badges=moderator/1,subscriber/6;color=#1E90FF;display-name=CoolViewer;id=abc-123;mod=1;subscriber=1;tmi-sent-ts=1700000000000 ' +
  ':coolviewer!coolviewer@coolviewer.tmi.twitch.tv PRIVMSG #loomie :hey @Loomie how are you?';

describe('unescapeTag', () => {
  it('decodes IRCv3 escapes', () => {
    expect(unescapeTag('hello\\sworld\\:\\\\x\\n')).toBe('hello world;\\x\n');
    expect(unescapeTag('trailing\\')).toBe('trailing');
  });
});

describe('parseIrcLine', () => {
  it('parses tags, prefix, command and trailing param', () => {
    const m = parseIrcLine(PRIVMSG)!;
    expect(m.command).toBe('PRIVMSG');
    expect(m.prefix).toBe('coolviewer!coolviewer@coolviewer.tmi.twitch.tv');
    expect(m.params).toEqual(['#loomie', 'hey @Loomie how are you?']);
    expect(m.tags['display-name']).toBe('CoolViewer');
    expect(m.tags.mod).toBe('1');
  });
  it('parses PING without prefix', () => {
    expect(parseIrcLine('PING :tmi.twitch.tv')).toEqual({ tags: {}, prefix: null, command: 'PING', params: ['tmi.twitch.tv'] });
  });
  it('keeps colons inside the trailing param', () => {
    expect(parseIrcLine(':a PRIVMSG #c :time is 12:30 :)')!.params[1]).toBe('time is 12:30 :)');
  });
  it('handles valueless tags and returns null for junk', () => {
    expect(parseIrcLine('@flag;k=v :x NOTICE * :hi')!.tags).toEqual({ flag: '', k: 'v' });
    expect(parseIrcLine('')).toBeNull();
    expect(parseIrcLine('@onlytags')).toBeNull();
  });
});

describe('twitchPrivmsgToChat', () => {
  it('maps a PRIVMSG to a ChatMessage', () => {
    const c = twitchPrivmsgToChat(parseIrcLine(PRIVMSG)!)!;
    expect(c).toMatchObject({
      id: 'abc-123', platform: 'twitch', user: 'CoolViewer', color: '#1E90FF',
      text: 'hey @Loomie how are you?', ts: 1700000000000, isMod: true, isSub: true, isHost: false,
    });
  });
  it('unwraps /me actions and flags the broadcaster', () => {
    const c = twitchPrivmsgToChat(parseIrcLine('@badges=broadcaster/1 :me!me@me PRIVMSG #me :\u0001ACTION waves\u0001')!, 5)!;
    expect(c.text).toBe('waves');
    expect(c.isHost).toBe(true);
    expect(c.isMod).toBe(true);
    expect(c.user).toBe('me');
    expect(c.ts).toBe(5);
  });
  it('rejects unsafe colours and non-PRIVMSG commands', () => {
    const c = twitchPrivmsgToChat(parseIrcLine('@color=red;"onload= :u!u@u PRIVMSG #c :x')!)!;
    expect(c.color).toBeNull();
    expect(twitchPrivmsgToChat(parseIrcLine(':tmi.twitch.tv 001 justinfan :Welcome')!)).toBeNull();
  });
});

describe('channel / video id parsing', () => {
  it.each([
    ['Loomie', 'loomie'], ['#Loomie', 'loomie'], ['https://www.twitch.tv/Loomie', 'loomie'], ['twitch.tv/some_user/', 'some_user'],
    ['ab', ''], ['bad name', ''], ['https://evil.com/x', ''],
  ])('twitch %s -> %s', (i, o) => expect(normalizeTwitchChannel(i)).toBe(o));

  it.each([
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?si=x', 'dQw4w9WgXcQ'],
    ['nope', ''],
  ])('youtube %s -> %s', (i, o) => expect(parseYouTubeVideoId(i)).toBe(o));
});
