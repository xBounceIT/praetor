type SessionFixture = { userId: string; activeRole?: string };

const sessions = new Map<string, SessionFixture>();

export const sessionFixture = (fixture: SessionFixture) => {
  const key = `session-fixture-${sessions.size}`;
  sessions.set(key, fixture);
  return key;
};

export const getSessionFixture = (key: string) => sessions.get(key);
