// Per-browser-window participant identity. We use sessionStorage (not
// localStorage) so each window/tab is an independent board member — opening a
// second tab lets you join the same session as a different participant, which
// is ideal for demos.

const ID_KEY = 'santa-keynote-participant-id';
const NAME_KEY = 'santa-keynote-username';

export function getParticipantId(): string {
  let id = sessionStorage.getItem(ID_KEY);
  if (!id) {
    id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    sessionStorage.setItem(ID_KEY, id);
  }
  return id;
}

export function getUsername(): string | null {
  const name = sessionStorage.getItem(NAME_KEY);
  return name && name.trim() ? name : null;
}

export function setUsername(name: string): void {
  sessionStorage.setItem(NAME_KEY, name.trim().slice(0, 24));
}
