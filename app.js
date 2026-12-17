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
const myEntries = document.querySelector("#my-entries");
const partnerEntries = document.querySelector("#partner-entries");
const partnerEntryPanel = document.querySelector("#partner-entry-panel");
const partnerEntryButton = document.querySelector("#toggle-partner-entries");
const authorRoleSelect = document.querySelector("#author-role");
const journalTitle = document.querySelector("#journal-title");
const myEntriesTitle = document.querySelector("#my-entries-title");
const partnerEntriesTitle = document.querySelector("#partner-entries-title");
const optionalTitle = document.querySelector("#optional-title");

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

function possessive(name) {
  return name.endsWith("s") ? `${name}’` : `${name}’s`;
}

function nameForRole(role) {
  return role === "owner" ? "Migz" : "Geia";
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
      const note = document.createElement("p");
      note.className = "entry-note";
      note.textContent = entry.body;
      group.append(note);
    }

    container.append(group);
  }
}

async function journalRequest(action, passphrase, data = {}) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/journal`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ action, passphrase, ...data }),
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
  authForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = true;
  });
  showMessage(
    authStatus,
    "I haven't connected the journal yet. Ask me to finish setting it up.",
    "error",
  );
} else {
  let activePassphrase = null;
  let stateVersion = 0;

  async function loadEntries(authorRole, passphrase) {
    const result = await journalRequest("list", passphrase, { authorRole });
    return result.entries;
  }

  function updateRoleCopy() {
    const isOwner = authorRoleSelect.value === "owner";
    const partnerName = nameForRole(isOwner ? "geia" : "owner");
    journalTitle.textContent = "How was your day?";
    myEntriesTitle.textContent = "Your days";
    optionalTitle.textContent = `${partnerName}’s days`;
    partnerEntriesTitle.textContent = `${partnerName}’s days`;
    partnerEntryButton.textContent = `Read ${possessive(partnerName)} days`;
  }

  async function openJournal(passphrase) {
    const version = ++stateVersion;
    const submitButton = authForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showMessage(authStatus, "Checking the password...");

    try {
      const entries = await loadEntries(authorRoleSelect.value, passphrase);
      if (version !== stateVersion) {
        return;
      }

      activePassphrase = passphrase;
      updateRoleCopy();
      entryDate.value = localDateString();
      partnerEntryPanel.hidden = true;
      partnerEntryButton.setAttribute("aria-expanded", "false");
      renderEntries(myEntries, entries, "No notes yet. You can add one whenever you want.");
      journal.hidden = false;
      authPanel.hidden = true;
      authForm.reset();
      showMessage(entryStatus, "");
    } catch (error) {
      if (version === stateVersion) {
        activePassphrase = null;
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

  function lockJournal(message = "The journal is locked.") {
    stateVersion += 1;
    activePassphrase = null;
    journal.hidden = true;
    authPanel.hidden = false;
    authForm.reset();
    authorRoleSelect.value = "owner";
    partnerEntryPanel.hidden = true;
    partnerEntryButton.setAttribute("aria-expanded", "false");
    updateRoleCopy();
    showMessage(authStatus, message);
  }

  async function refreshOwnEntries(version = stateVersion) {
    const passphrase = activePassphrase;
    if (!passphrase) {
      return;
    }

    try {
      const entries = await loadEntries(authorRoleSelect.value, passphrase);
      if (version !== stateVersion || activePassphrase !== passphrase) {
        return;
      }
      renderEntries(myEntries, entries, "No notes yet. You can add one whenever you want.");
    } catch (error) {
      if (version === stateVersion && activePassphrase === passphrase) {
        if (error.status === 401 || error.status === 429) {
          lockJournal(error.message);
        } else {
          showMessage(entryStatus, `Couldn't load your notes: ${error.message}`, "error");
        }
      }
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

  authorRoleSelect.addEventListener("change", async () => {
    if (!activePassphrase) {
      return;
    }
    const version = ++stateVersion;
    partnerEntryPanel.hidden = true;
    partnerEntryButton.setAttribute("aria-expanded", "false");
    updateRoleCopy();
    await refreshOwnEntries(version);
  });

  entryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const passphrase = activePassphrase;
    if (!passphrase) {
      showMessage(entryStatus, "Unlock the journal before saving a note.", "error");
      return;
    }

    const body = entryBody.value.trim();
    if (!body) {
      showMessage(entryStatus, "Write a note before saving.", "error");
      return;
    }

    saveEntryButton.disabled = true;
    showMessage(entryStatus, "Saving your note...");
    const version = stateVersion;
    try {
      await journalRequest("save", passphrase, {
        authorRole: authorRoleSelect.value,
        entryDate: entryDate.value,
        body,
      });
      if (version !== stateVersion || activePassphrase !== passphrase) {
        return;
      }
      entryBody.value = "";
      showMessage(entryStatus, "Your note is saved.");
      await refreshOwnEntries(version);
    } catch (error) {
      if (version === stateVersion && activePassphrase === passphrase) {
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

  partnerEntryButton.addEventListener("click", async () => {
    const passphrase = activePassphrase;
    if (!passphrase) {
      return;
    }

    if (!partnerEntryPanel.hidden) {
      partnerEntryPanel.hidden = true;
      partnerEntryButton.setAttribute("aria-expanded", "false");
      updateRoleCopy();
      partnerEntries.replaceChildren();
      return;
    }

    partnerEntryButton.disabled = true;
    const version = stateVersion;
    const partnerRole = authorRoleSelect.value === "owner" ? "geia" : "owner";
    const partnerName = nameForRole(partnerRole);
    partnerEntryButton.textContent = `Opening ${possessive(partnerName)} notes...`;
    try {
      const entries = await loadEntries(partnerRole, passphrase);
      if (version !== stateVersion || activePassphrase !== passphrase) {
        return;
      }
      const emptyMessage = `${partnerName} hasn't added any notes yet.`;
      renderEntries(partnerEntries, entries, emptyMessage);
      partnerEntryPanel.hidden = false;
      partnerEntryButton.setAttribute("aria-expanded", "true");
      partnerEntryButton.textContent = `Close ${possessive(partnerName)} days`;
    } catch (error) {
      if (version === stateVersion && activePassphrase === passphrase) {
        if (error.status === 401 || error.status === 429) {
          lockJournal(error.message);
        } else {
          showMessage(
            entryStatus,
            `Couldn't load ${possessive(partnerName)} notes: ${error.message}`,
            "error",
          );
        }
      }
    } finally {
      partnerEntryButton.disabled = false;
      if (version !== stateVersion || activePassphrase !== passphrase) {
        return;
      }
      if (partnerEntryPanel.hidden) {
        updateRoleCopy();
      }
    }
  });
}
