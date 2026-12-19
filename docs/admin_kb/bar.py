EASY_BAR: list[tuple[str, str]] = [
    ("Says what it's for.", "One plain sentence under the page title explains what you do here. No internal words (slug, RLS, fixture, preview workspace, SDG without its full name, ADMIN_RECORDS)."),
    ("One obvious next step.", "One primary button per screen, named for the result (\"Save project\", \"Record expense\"), not the mechanism."),
    ("Every field is labelled.", "Visible label above each input; placeholder is only an example, never the label; a short hint when the format isn't obvious (dates, money, file types)."),
    ("Smart defaults and pickers.", "Dates use a date picker. Money is typed as pesos and formatted automatically. Lists offer every valid choice (all 17 SDGs, every committee). Web addresses are generated from the title."),
    ("Mistakes are hard and recoverable.", "Deleting or unpublishing asks for confirmation in plain words. Where possible, show \"Undo\" after the action. Leaving a page with unsaved changes warns first."),
    ("Clear feedback.", "After every save the page says exactly what happened: \"Saved\", \"Saved in test mode only (the live site is unchanged)\" or \"Couldn't save: reason + what to do\". Errors appear next to the field and in a summary at the top of the form."),
    ("Nothing hidden or cut off.", "No sideways scrolling at 320px wide. Nothing overlaps. Buttons are at least 44×44px on touch screens."),
    ("Consistent words and looks.", "The same thing has the same name everywhere (see the glossary). The same component looks and behaves the same on every page. There is one page title, with no repeated hero banner."),
    ("Not too much text.", "No paragraph over about 40 words on a working screen. Longer help goes behind a \"Learn more\" link or disclosure."),
    ("Works for everyone.", "Keyboard-only use works, focus is always visible, screen readers get names and states, contrast passes WCAG 2.2 AA in light and dark, and it respects reduced motion."),
]

GLOSSARY: list[tuple[str, str]] = [
    ("Finances", "Spending Management, Funds, Ledger (as page names)"),
    ("Records", "Official records, Admin records, Record library"),
    ("Web address", "Slug, Project Slug"),
    ("Responsible committee", "Committee Owner, Owner"),
    ("UN Sustainable Development Goals (SDGs)", "SDGs / Tags (first mention on a page)"),
    ("Public page", "Public detail page, Public story"),
    ("Test mode", "Preview workspace, (preview), Local preview only"),
    ("Messages", "Feedback items, Student messages (as page names)"),
]
