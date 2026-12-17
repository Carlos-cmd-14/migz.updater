import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./app-config.js";

const authPanel = document.querySelector("#auth-panel");
const authForm = document.querySelector("#auth-form");
const authStatus = document.querySelector("#auth-status");
const signOutButton = document.querySelector("#sign-out-button");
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
const optionalSection = partnerEntryButton.closest(".optional-section");
const entryPrivacyHint = document.querySelector(".form-hint");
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
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  let activeSession = null;
  let activeMember = null;
  let members = [];
  let sessionVersion = 0;

  async function loadEntries(authorId) {
    const { data, error } = await supabase
      .from("daily_entries")
      .select("id, author_id, entry_date, body, created_at")
      .eq("author_id", authorId)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }
    return data;
  }

  async function loadJournal(session) {
    const version = ++sessionVersion;
    activeSession = session;
    activeMember = null;
    members = [];
    saveEntryButton.disabled = false;
    partnerEntryButton.disabled = false;
    journal.hidden = true;
    authPanel.hidden = false;
    signOutButton.hidden = true;

    if (!session) {
      showMessage(authStatus, "Use one of our invited email accounts to sign in.");
      return;
    }

    showMessage(authStatus, "Checking your access...");
    signOutButton.hidden = false;

    const { data, error } = await supabase
      .from("journal_members")
      .select("user_id, display_name, journal_role");

    if (version !== sessionVersion) {
      return;
    }
    if (error) {
      showMessage(
        authStatus,
        `Couldn't check your access: ${error.message}`,
        "error",
      );
      return;
    }

    members = data;
    activeMember = members.find((member) => member.user_id === session.user.id);
    if (!activeMember) {
      showMessage(
        authStatus,
        "This email isn't on our list yet. Tell me and I'll add it, then sign in again.",
        "error",
      );
      return;
    }

    const isOwner = activeMember.journal_role === "owner";
    const hasOwner = members.some((member) => member.journal_role === "owner");
    const hasGeia = members.some((member) => member.journal_role === "geia");
    const ownerOnly = members.length === 1 && isOwner;
    const sharedJournalReady =
      members.length === 2 && hasOwner && hasGeia;

    if (!ownerOnly && !sharedJournalReady) {
      showMessage(
        authStatus,
        "I haven't finished setting up both accounts yet. Try again later.",
        "error",
      );
      return;
    }

    const geiaName = members.find((member) => member.journal_role === "geia")?.display_name || "Geia";
    journalTitle.textContent = "How was your day?";
    myEntriesTitle.textContent = "Your days";
    optionalSection.hidden = ownerOnly;
    entryPrivacyHint.textContent = ownerOnly
      ? "Only I can read these notes for now."
      : "Only you and I can read these notes.";
    optionalTitle.textContent = isOwner
      ? `${geiaName}’s days`
      : "My days";
    partnerEntriesTitle.textContent = isOwner ? `${geiaName}’s days` : "My days";
    partnerEntryButton.textContent = isOwner
      ? `Read ${possessive(geiaName)} days`
      : "Read my days";

    entryDate.value = localDateString();
    journal.hidden = false;
    authPanel.hidden = true;
    partnerEntryPanel.hidden = true;
    partnerEntryButton.setAttribute("aria-expanded", "false");
    showMessage(entryStatus, "");

    try {
      const entries = await loadEntries(activeMember.user_id);
      if (version !== sessionVersion) {
        return;
      }
      renderEntries(myEntries, entries, "No notes yet. You can add one whenever you want.");
    } catch (loadError) {
      if (version === sessionVersion) {
        showMessage(entryStatus, `Couldn't load your notes: ${loadError.message}`, "error");
      }
    }
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = authForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showMessage(authStatus, "Sending you a sign-in link...");

    const email = new FormData(authForm).get("email");
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href.split(/[?#]/)[0] },
    });

    submitButton.disabled = false;
    if (error) {
      showMessage(authStatus, `Couldn't send the sign-in link: ${error.message}`, "error");
      return;
    }

    showMessage(authStatus, "Check your inbox for the sign-in link.");
  });

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      showMessage(entryStatus, `Couldn't sign out: ${error.message}`, "error");
    }
  }

  signOutButton.addEventListener("click", signOut);
  journalSignOut.addEventListener("click", signOut);

  entryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeSession || !activeMember) {
      showMessage(entryStatus, "Sign in again before saving a note.", "error");
      return;
    }

    const body = entryBody.value.trim();
    if (!body) {
      showMessage(entryStatus, "Write a note before saving.", "error");
      return;
    }

    saveEntryButton.disabled = true;
    showMessage(entryStatus, "Saving your note...");
    const version = sessionVersion;
    const authorId = activeSession.user.id;
    const { error } = await supabase.from("daily_entries").insert({
      author_id: authorId,
      entry_date: entryDate.value,
      body,
    });
    saveEntryButton.disabled = false;

    if (version !== sessionVersion || activeSession?.user.id !== authorId) {
      return;
    }
    if (error) {
      showMessage(entryStatus, `Couldn't save your note: ${error.message}`, "error");
      return;
    }

    entryBody.value = "";
    showMessage(entryStatus, "Your note is saved.");
    try {
      renderEntries(
        myEntries,
        await loadEntries(activeMember.user_id),
        "No notes yet. You can add one whenever you want.",
      );
    } catch (loadError) {
      showMessage(entryStatus, `Your note was saved, but I couldn't refresh the list: ${loadError.message}`, "error");
    }
  });

  partnerEntryButton.addEventListener("click", async () => {
    if (!activeMember) {
      return;
    }

    const counterpart = members.find((member) => member.user_id !== activeMember.user_id);
    if (!counterpart) {
      return;
    }

    if (!partnerEntryPanel.hidden) {
      partnerEntryPanel.hidden = true;
      partnerEntryButton.setAttribute("aria-expanded", "false");
      partnerEntryButton.textContent =
        activeMember.journal_role === "owner"
          ? `Read ${possessive(members.find((member) => member.journal_role === "geia").display_name)} days`
          : "Read my days";
      partnerEntries.replaceChildren();
      return;
    }

    partnerEntryButton.disabled = true;
    partnerEntryButton.textContent = "Opening my notes...";
    const version = sessionVersion;
    const memberId = activeMember.user_id;
    try {
      const entries = await loadEntries(counterpart.user_id);
      if (version !== sessionVersion) {
        return;
      }
      renderEntries(partnerEntries, entries, "I haven't added any notes yet.");
      partnerEntryPanel.hidden = false;
      partnerEntryButton.setAttribute("aria-expanded", "true");
      partnerEntryButton.textContent = "Close my days";
    } catch (error) {
      if (version === sessionVersion) {
        showMessage(entryStatus, `Couldn't load my notes: ${error.message}`, "error");
      }
    } finally {
      partnerEntryButton.disabled = false;
      if (version !== sessionVersion || activeMember?.user_id !== memberId) {
        return;
      }
      if (partnerEntryPanel.hidden) {
        partnerEntryButton.textContent =
          activeMember.journal_role === "owner"
            ? `Read ${possessive(members.find((member) => member.journal_role === "geia")?.display_name || "Geia")} days`
            : "Read my days";
      }
    }
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      void loadJournal(session);
    }, 0);
  });
}
