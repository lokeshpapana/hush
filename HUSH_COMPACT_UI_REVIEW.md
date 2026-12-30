# Hush 1.1 compact UI review candidate

Owner feedback: replace the chat-sized interface with a small top bar. The
new store entry initially renders only a narrow 354px strip: Hush mark,
Listen/Listening, keyboard icon, Silent toggle, settings gear. No banner,
large heading, default chat transcript, introductory prompt or permanent
settings panel. Type reveals a small command panel; local transcript brings
the editable input into view; reviewed actions and results expand only when
needed. The guide and model queues remain accessible in settings, and the
existing task, export, undo, local voice, guard and provider paths remain.

Settings offer an explicit per-panel opt-in to spoken **new task replies**,
off by default, exact browser-reported local voice selection, one-task or
continuous listening, Guide & queues and privacy. A selected unavailable
voice is refused, not replaced by a cloud voice. Silent Mode switches to
text-only chat without a listener or speaker. Switching mode unmounts the
previous voice controls and stops audio/mic. Settings choices are temporary
to the panel; no new storage or host permissions. Speech generation still
needs the optional separately configured companion.

The existing verified 1.1 Microsoft Add-ons draft remains untouched while
the user reviews the UI. V1.0 remains live. The revised privacy/listing
copy is a source draft; no certification submission or publication.

All deterministic/guarded task and mocked model/voice/guide tests passed,
22/22 labelled task cases, compact React render confirms initial strip/no
task form, local selected voice and refusal without online fallback verified.
The store 1.1 package built. Actual installed browser, physical speech,
provider and store acceptance remain pending. A synthetic sandbox may
demonstrate the exact UI and handler behavior with simulated speech; it is
not a microphone or real site test.
