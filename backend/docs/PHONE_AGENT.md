# Phone agent (JARVIS-style)

The **server decides**, the **Android app executes**. Design follows Open-AutoGLM and Mobilerun (droidrun):
screenshot + UI tree -> one action -> repeat, with human takeover for anything sensitive.

## 1. Quick commands (no AI call, instant)
`POST /api/phone/plan {"text":"youtube par kesariya chalao"}` -> `{plan}`
or send `"device":"android"` in `/api/chat` and read `phoneTask` in the reply.

| plan.kind | meaning |
|---|---|
| `direct` | run `plan.steps` now (open_intent, launch_app, call_contact, compose_sms, set_alarm, swipe, back, home...) |
| `clarify` | speak `plan.question` (e.g. "Kaunsa gaana?") and ask again — vague requests are NOT executed literally |
| `agent` | start the loop below with `plan.goal` (e.g. "Claude kholo aur message bhejo ...") |
| `null` | not a phone command, use normal chat |

Calls and sends always include a `needs_confirmation` step: show the user what will happen and wait for "haan".

## 2. Agent loop
`POST /api/phone/step`
```json
{ "goal": "...", "app": "com.anthropic.claude",
  "ui": [{"id":1,"text":"Message","cls":"android.widget.EditText","clickable":true,"editable":true}],
  "screenshot": "data:image/jpeg;base64,...",
  "history": [{"action":{"action":"tap","id":4},"result":"ok"}] }
```
Reply: `{ "action": {"action":"tap","id":7}, "thought":"..." }`. Execute it, then call again with the new screen.
Actions: launch_app, open_intent, tap{id|x,y 0-1000}, long_press, double_tap, type_text, swipe{up|down|left|right},
back, home, recents, wait, needs_confirmation, take_over, finish.

Server-side safety: 40-step cap, same-action loop detection, bank/UPI/payment apps denied, screens showing
password/OTP/PIN/payment/CAPTCHA -> `take_over`, URI allow-list for `open_intent`, send/post/delete/buy -> confirmation first.
After `needs_confirmation` the app asks the user, then adds `{"result":"confirmed"}` to history.

## 3. Android executor (reference, NOT built or tested here)
- `AccessibilityService` (canRetrieveWindowContent, canPerformGestures): dump the node tree to the `ui` array,
  `performAction(ACTION_CLICK)`, `dispatchGesture` for swipes, `ACTION_SET_TEXT` for typing, `GLOBAL_ACTION_BACK/HOME/RECENTS`.
- Screenshot: `AccessibilityService.takeScreenshot()` (Android 11+) or MediaProjection; send JPEG ~720px wide.
- `launch_app`: `packageManager.getLaunchIntentForPackage`; `open_intent`: `Intent(ACTION_VIEW, uri)` (`tel:` uses ACTION_DIAL).
- `call_contact` / `compose_sms`: look up the name in Contacts (READ_CONTACTS), then dial / open the SMS composer.
- Users must enable the accessibility service manually; show a persistent "agent running" notice and a stop button.
- If the screenshot is black, the screen is protected: call `take_over`.
