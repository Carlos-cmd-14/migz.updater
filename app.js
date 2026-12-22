import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./app-config.js";

const authPanel = document.querySelector("#auth-panel");
const authForm = document.querySelector("#auth-form");
const authStatus = document.querySelector("#auth-status");
const journal = document.querySelector("#journal");
const journalSignOut = document.querySelector("#journal-sign-out");
const entryForm = document.querySelector("#entry-form");
const entryDate = document.querySelector("#entry-date");
const entryBody = document.querySelector("#entry-body");
const entryStatus = document.querySelector("#entry-status");
const saveEntryButton = document.querySelector("#save-entry-button");
const visibleEntries = document.querySelector("#visible-entries");
const pageTitleName = document.querySelector("#page-title-name");
const journalTitle = document.querySelector("#journal-title");
const visibleEntriesTitle = document.querySelector("#visible-entries-title");
const visibleEntriesEyebrow = document.querySelector("#visible-entries-eyebrow");
const authorRoleSelect = document.querySelector("#author-role");
const authorRoleLabel = document.querySelector('label[for="author-role"]');

const SESSION_KEY = "journal-session";
const TOKEN_HEADER = "x-journal-token";

const configured =
  SUPABASE_URL.startsWith("https://") &&
  SUPABASE_ANON_KEY.length > 10 &&
  !SUPABASE_URL.includes("YOUR_") &&
  !SUPABASE_ANON_KEY.includes("YOUR_");

function showMessage(element, message, kind = "") {
  element.textContent = message;
  element.dataset.kind = kind;
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatEntryDate(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatEntryTimestamp(timestamp) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(timestamp));
}

function renderEntries(container, entries, emptyMessage) {
  container.replaceChildren();

  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-message";
    empty.textContent = emptyMessage;
    container.append(empty);
    return;
  }

  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.entry_date)) {
      groups.set(entry.entry_date, []);
    }
    groups.get(entry.entry_date).push(entry);
  }

  for (const [date, datedEntries] of groups) {
    const group = document.createElement("article");
    group.className = "entry-day";

    const heading = document.createElement("h3");
    heading.className = "entry-date";
    heading.textContent = formatEntryDate(date);
    group.append(heading);

    for (const entry of datedEntries) {
      const noteItem = document.createElement("div");
      noteItem.className = "entry-note-item";

      const timestamp = document.createElement("time");
      timestamp.className = "entry-time";
      timestamp.dateTime = entry.created_at;
      timestamp.textContent = `Added ${formatEntryTimestamp(entry.created_at)}`;

      const note = document.createElement("p");
      note.className = "entry-note";
      note.textContent = entry.body;

      noteItem.append(timestamp, note);
      group.append(noteItem);
    }

    container.append(group);
  }
}

// The "Who's using this?" dropdown is no longer needed: the password decides
// who you are, and the server tells the page. index.html stays as it is.
function hideRolePicker() {
  if (authorRoleSelect) {
    authorRoleSelect.hidden = true;
    authorRoleSelect.required = false;
    authorRoleSelect.removeAttribute("required");
  }
  if (authorRoleLabel) {
    authorRoleLabel.hidden = true;
  }
}

function readStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.token !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.partnerName !== "string"
    ) {
      return null;
    }
    if (typeof parsed.expiresAt === "number" && parsed.expiresAt * 1000 <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function storeSession(session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // A blocked sessionStorage only costs a password retype on refresh.
  }
}

function clearStoredSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

async function journalRequest(action, data = {}, token = null) {
  const headers = {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
  if (token) {
    headers[TOKEN_HEADER] = token;
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/journal`, {
    method: "POST",
    headers,
    body: JSON.stringify({ action, ...data }),
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The journal service returned an invalid response.");
  }

  if (!response.ok) {
    const error = new Error(
      typeof result.error === "string"
        ? result.error
        : `The journal service returned ${response.status}.`,
    );
    error.status = response.status;
    throw error;
  }

  return result;
}

if (!configured) {
  authPanel.hidden = false;
  authForm.querySelectorAll("input, select, button").forEach((control) => {
    control.disabled = true;
  });
  showMessage(
    authStatus,
    "I haven't connected the journal yet. Ask me to finish setting it up.",
    "error",
  );
} else {
  hideRolePicker();

  let session = null;
  let stateVersion = 0;

  function sessionIsCurrent(version) {
    return version === stateVersion && session !== null;
  }

  function updateRoleCopy() {
    pageTitleName.textContent = session.name;
    journalTitle.textContent = "How was your day?";
    visibleEntriesEyebrow.textContent = `Notes from ${session.partnerName}`;
    visibleEntriesTitle.textContent = `${session.partnerName}’s days`;
  }

  async function loadEntries(token) {
    const result = await journalRequest("list", {}, token);
    return Array.isArray(result.entries) ? result.entries : [];
  }

  function showJournal(entries) {
    updateRoleCopy();
    entryDate.value = localDateString();
    renderEntries(
      visibleEntries,
      entries,
      `${session.partnerName} hasn't added any notes yet.`,
    );
    journal.hidden = false;
    authPanel.hidden = true;
    authForm.reset();
    showMessage(entryStatus, "");
  }

  function lockJournal(message = "The journal is locked.") {
    stateVersion += 1;
    session = null;
    clearStoredSession();
    journal.hidden = true;
    authPanel.hidden = false;
    authForm.reset();
    pageTitleName.textContent = "there";
    showMessage(authStatus, message);
  }

  async function openJournal(passphrase) {
    const version = ++stateVersion;
    const submitButton = authForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showMessage(authStatus, "Checking the password...");

    try {
      const login = await journalRequest("login", { passphrase });
      if (version !== stateVersion) {
        return;
      }
      if (
        typeof login.token !== "string" ||
        typeof login.role !== "string" ||
        typeof login.name !== "string" ||
        typeof login.partnerName !== "string"
      ) {
        throw new Error("The journal service sent an unexpected answer.");
      }

      session = {
        token: login.token,
        role: login.role,
        name: login.name,
        partnerName: login.partnerName,
        expiresAt: typeof login.expiresAt === "number" ? login.expiresAt : null,
      };

      const entries = await loadEntries(session.token);
      if (version !== stateVersion || !session) {
        return;
      }
      storeSession(session);
      showJournal(entries);
    } catch (error) {
      if (version === stateVersion) {
        session = null;
        clearStoredSession();
        journal.hidden = true;
        authPanel.hidden = false;
        showMessage(authStatus, `Couldn't open the journal: ${error.message}`, "error");
      }
    } finally {
      if (version === stateVersion) {
        submitButton.disabled = false;
      }
    }
  }

  async function refreshVisibleEntries(version = stateVersion) {
    if (!session) {
      return;
    }
    const token = session.token;

    try {
      const entries = await loadEntries(token);
      if (!sessionIsCurrent(version) || session.token !== token) {
        return;
      }
      renderEntries(
        visibleEntries,
        entries,
        `${session.partnerName} hasn't added any notes yet.`,
      );
    } catch (error) {
      if (!sessionIsCurrent(version) || session.token !== token) {
        return;
      }
      if (error.status === 401 || error.status === 429) {
        lockJournal(error.message);
      } else {
        showMessage(entryStatus, `Couldn't load your notes: ${error.message}`, "error");
      }
    }
  }

  async function resumeStoredSession() {
    const stored = readStoredSession();
    if (!stored) {
      return false;
    }

    const version = ++stateVersion;
    session = stored;
    try {
      const entries = await loadEntries(stored.token);
      if (!sessionIsCurrent(version)) {
        return true;
      }
      showJournal(entries);
      return true;
    } catch (error) {
      if (sessionIsCurrent(version)) {
        session = null;
        clearStoredSession();
        showMessage(
          authStatus,
          error.status === 401 || error.status === 429
            ? error.message
            : "Enter the password to open the journal.",
          error.status === 401 || error.status === 429 ? "error" : "",
        );
      }
      return false;
    }
  }

  authPanel.hidden = false;
  showMessage(authStatus, "Enter the password to open the journal.");

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const passphrase = new FormData(authForm).get("passphrase");
    if (typeof passphrase === "string" && passphrase.length > 0) {
      await openJournal(passphrase);
    }
  });

  journalSignOut.addEventListener("click", () => lockJournal());

  entryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!session) {
      showMessage(entryStatus, "Unlock the journal before saving a note.", "error");
      return;
    }

    const body = entryBody.value.trim();
    if (!body) {
      showMessage(entryStatus, "Write a note before saving.", "error");
      return;
    }

    const token = session.token;
    saveEntryButton.disabled = true;
    showMessage(entryStatus, "Saving your note...");
    const version = stateVersion;
    try {
      await journalRequest(
        "save",
        { entryDate: entryDate.value, body },
        token,
      );
      if (!sessionIsCurrent(version) || session.token !== token) {
        return;
      }
      entryBody.value = "";
      showMessage(entryStatus, `Your note is saved for ${session.partnerName}.`);
      await refreshVisibleEntries(version);
    } catch (error) {
      if (sessionIsCurrent(version) && session.token === token) {
        if (error.status === 401 || error.status === 429) {
          lockJournal(error.message);
        } else {
          showMessage(entryStatus, `Couldn't save your note: ${error.message}`, "error");
        }
      }
    } finally {
      saveEntryButton.disabled = false;
    }
  });

  resumeStoredSession();
}
