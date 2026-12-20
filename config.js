// ---------------------------------------------------------------------------
// Big Ticket Tracker — configuration
// Edit these values; nothing else in the code needs to change.
// ---------------------------------------------------------------------------
window.TRACKER_CONFIG = {
  // Leave this EMPTY for a public deployment. Visitors are then asked for the
  // sheet link/ID on first visit, and it is stored only in their own browser,
  // so your sheet ID never appears in the website's code or on GitHub.
  // (Only fill it in for a private/local copy you don't publish.)
  sheetId: "",

  // Default tab name suggested on the setup screen.
  sheetName: "Big Ticket",

  // Currency + number formatting (ISO 4217 code, BCP 47 locale).
  currency: "SGD",
  locale: "en-SG",

  // How to read dates typed like 06/07/2022 — "DMY" (6 July) or "MDY" (June 7).
  // ISO dates (2022-06-06) are always read correctly.
  dateOrder: "DMY",

  // Dashboard title shown in the header.
  title: "Big Ticket Tracker",
};
