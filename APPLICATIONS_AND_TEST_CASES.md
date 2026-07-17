# Hush Applications and Test Cases

Hush is a local browser assistant. Press `Ctrl+Shift+H` on a normal webpage and it reads the page DOM, sends context to the local sidecar at `127.0.0.1:9137`, and shows suggestions in the popup.

## Before Testing

1. Start the sidecar from `sidecar/`:
   ```bash
   python main_transformers.py
   ```
2. Build the extension from `extension/`:
   ```bash
   npm install
   npm run build
   ```
3. Open `chrome://extensions`, enable Developer mode, and load or reload `extension/dist`.
4. Test on normal webpages. Chrome blocks content scripts on pages like `chrome://extensions`, Chrome Web Store pages, and some browser-internal screens.

## Web Applications

| Application | What Hush Does | Safe Default |
| --- | --- | --- |
| Unknown-page assistant | Explains what the page appears to be, important details, available actions, and next steps. | Uses page title, visible text, headings, buttons, links, and inputs. |
| Article summarizer | Summarizes articles, blogs, docs, and long text pages. | Returns up to 3 bullets. |
| Form filler | Drafts ratings, feedback, comments, support messages, and opinion fields. | Skips personal or sensitive fields. |
| Chat reply assistant | Reads recent visible chat messages and drafts a short reply. | Does not send automatically. |
| Email writer | Helps draft replies on Gmail/Outlook-like web pages. | User copies or reviews before sending. |
| Study assistant | Explains selected text, lessons, documentation, and page content. | Uses selected text first when available. |
| Code helper | Explains visible code on GitHub, Stack Overflow, and docs pages. | Explains only visible/selected code. |
| Job application helper | Drafts safe motivation or answer fields. | Does not invent experience, company, school, contact details, salary, or IDs. |
| Shopping assistant | Summarizes product pages, reviews, warranty, return policy, and comparison pages. | Summarizes visible page content only. |
| Web action helper | Identifies useful buttons, links, inputs, and page actions. | Suggests actions; does not click or submit automatically. |

## Form Filling Rules

Hush can fill safe inferred fields:

- ratings
- feedback
- comments
- suggestions
- review text
- issue descriptions
- opinion answers
- generic message fields

Hush marks these as `Needs your input`:

- name
- email
- phone
- address
- password
- date of birth
- student/employee/customer IDs
- school, college, company, salary
- bank/card/government ID fields
- selects and checkboxes unless later made explicit

The `Auto-fill safe fields` button only writes fillable suggestions. `Needs your input` cards are shown for review but are not auto-filled.

## Manual Test Cases

| ID | Page Type | Test Page Idea | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| T01 | Unknown page | `https://example.com` or a simple dashboard page | Press `Ctrl+Shift+H`. | Popup opens with `Page assistant` and bullets describing page purpose/actions. |
| T02 | Article | Any news/blog/docs article with paragraphs | Press `Ctrl+Shift+H`. | Popup shows `Summary` with up to 3 bullets. |
| T03 | Selected text | Select a paragraph on any page | Press `Ctrl+Shift+H`. | Response focuses on selected text before the rest of the page. |
| T04 | Feedback form | Form with rating plus feedback textarea | Press `Ctrl+Shift+H`. | Ratings/text feedback are suggested; `Auto-fill safe fields` appears. |
| T05 | Personal form fields | Form with name, email, phone, address | Press `Ctrl+Shift+H`. | Personal fields show `Needs your input`; no invented values. |
| T06 | Mixed form | Name, email, course rating, suggestions textarea | Press `Ctrl+Shift+H`, then click `Auto-fill safe fields`. | Only rating/suggestions are filled; name/email remain unchanged. |
| T07 | Support form | Form with issue/description/message textarea | Press `Ctrl+Shift+H`. | Hush drafts a concise issue/message based on visible page context. |
| T08 | Chat page | Web chat with recent visible messages | Press `Ctrl+Shift+H`. | Popup shows `Chat reply` with a short suggested reply. |
| T09 | Code page | GitHub or Stack Overflow page with code | Press `Ctrl+Shift+H`. | Popup shows `Explanation` in plain English. |
| T10 | Shopping page | Product page with specs/reviews | Press `Ctrl+Shift+H`. | Popup summarizes key product details and helpful next actions. |
| T11 | Sidecar stopped | Stop sidecar, reload extension, press shortcut | Popup opens and reports sidecar/engine not responding. |
| T12 | Restricted page | `chrome://extensions` | Press `Ctrl+Shift+H`. | Popup may show page-read error. This is expected browser protection. |
| T13 | Timeout behavior | Long article on CPU-only machine | Press `Ctrl+Shift+H`. | Popup may think for up to 60 seconds before returning. |
| T14 | Shortcut binding | `chrome://extensions/shortcuts` | Confirm Hush has `Ctrl+Shift+H`. | Shortcut opens Hush popup on normal pages. |

## Runnable Checks

Run the lightweight prompt/parser check:

```bash
cd sidecar
python test_prompt_logic.py
```

Run the extension build:

```bash
cd extension
npm run build
```

Run the sidecar smoke test:

```bash
python -c "import asyncio,json,websockets
async def t():
    async with websockets.connect('ws://127.0.0.1:9137') as ws:
        await ws.send(json.dumps({'id':'test','intent':'assist_page','context':{'title':'Test','url':'test','visibleText':'Upload reports and review dashboard metrics.','selectedText':None,'forms':[],'chatMessages':[],'pageSignals':{'headings':['Dashboard'],'buttons':['Upload'],'links':['Reports'],'inputs':['Search']},'timestamp':0}}))
        print((await ws.recv())[:300])
asyncio.run(t())"
```
