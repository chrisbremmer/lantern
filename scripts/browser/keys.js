// Keyboard layout table (US) for Input.dispatchKeyEvent: what `key`, `code`, keyCode and
// text a physical key produces, with and without Shift.

/**
 * @typedef {object} PhysicalKey
 * @property {string} code      KeyboardEvent.code, e.g. "KeyA"
 * @property {number} keyCode   legacy virtual key code
 * @property {string} key       KeyboardEvent.key without Shift
 * @property {string} [shiftKey] KeyboardEvent.key with Shift, when it differs
 * @property {string} [text]    text typed without Shift ('' or absent for non-printing keys)
 * @property {number} [location] 1 = left, 2 = right, 3 = numpad
 * @property {string} [modifier] the modifier this key is: "Alt" | "Control" | "Meta" | "Shift"
 */

/** Modifier bit masks as the DevTools protocol defines them. */
export const MODIFIER_BITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** @type {PhysicalKey[]} */
const KEYS = [];

function add(code, keyCode, key, extra = {}) {
  KEYS.push({ code, keyCode, key, ...extra });
}

for (let i = 0; i < 26; i++) {
  const lower = String.fromCharCode(97 + i);
  const upper = lower.toUpperCase();
  add(`Key${upper}`, 65 + i, lower, { shiftKey: upper, text: lower });
}
const DIGIT_SHIFT = ')!@#$%^&*(';
for (let i = 0; i < 10; i++) add(`Digit${i}`, 48 + i, String(i), { shiftKey: DIGIT_SHIFT[i], text: String(i) });

for (const [code, keyCode, key, shiftKey] of [
  ['Backquote', 192, '`', '~'],
  ['Minus', 189, '-', '_'],
  ['Equal', 187, '=', '+'],
  ['BracketLeft', 219, '[', '{'],
  ['BracketRight', 221, ']', '}'],
  ['Backslash', 220, '\\', '|'],
  ['Semicolon', 186, ';', ':'],
  ['Quote', 222, "'", '"'],
  ['Comma', 188, ',', '<'],
  ['Period', 190, '.', '>'],
  ['Slash', 191, '/', '?'],
]) {
  add(code, keyCode, key, { shiftKey, text: key });
}

add('Space', 32, ' ', { text: ' ' });
add('Enter', 13, 'Enter', { text: '\r' });
add('Tab', 9, 'Tab');
add('Escape', 27, 'Escape');
add('Backspace', 8, 'Backspace');
add('Delete', 46, 'Delete');
add('Insert', 45, 'Insert');
add('ArrowLeft', 37, 'ArrowLeft');
add('ArrowUp', 38, 'ArrowUp');
add('ArrowRight', 39, 'ArrowRight');
add('ArrowDown', 40, 'ArrowDown');
add('Home', 36, 'Home');
add('End', 35, 'End');
add('PageUp', 33, 'PageUp');
add('PageDown', 34, 'PageDown');
add('CapsLock', 20, 'CapsLock');
for (let i = 1; i <= 12; i++) add(`F${i}`, 111 + i, `F${i}`);

add('ShiftLeft', 16, 'Shift', { location: 1, modifier: 'Shift' });
add('ShiftRight', 16, 'Shift', { location: 2, modifier: 'Shift' });
add('ControlLeft', 17, 'Control', { location: 1, modifier: 'Control' });
add('ControlRight', 17, 'Control', { location: 2, modifier: 'Control' });
add('AltLeft', 18, 'Alt', { location: 1, modifier: 'Alt' });
add('AltRight', 18, 'Alt', { location: 2, modifier: 'Alt' });
add('MetaLeft', 91, 'Meta', { location: 1, modifier: 'Meta' });
add('MetaRight', 93, 'Meta', { location: 2, modifier: 'Meta' });

const ALIASES = {
  Esc: 'Escape',
  Return: 'Enter',
  Del: 'Delete',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Spacebar: 'Space',
  Cmd: 'MetaLeft',
  Command: 'MetaLeft',
  Meta: 'MetaLeft',
  Ctrl: 'ControlLeft',
  Control: 'ControlLeft',
  Option: 'AltLeft',
  Alt: 'AltLeft',
  Shift: 'ShiftLeft',
  '\n': 'Enter',
  '\r': 'Enter',
  '\t': 'Tab',
};

/** @type {Map<string, { physical: PhysicalKey, shifted: boolean }>} */
const BY_NAME = new Map();
// Later entries must not displace earlier ones: "Shift" resolves to ShiftLeft, not ShiftRight.
function register(name, physical, shifted) {
  if (!BY_NAME.has(name)) BY_NAME.set(name, { physical, shifted });
}
for (const physical of KEYS) register(physical.code, physical, false);
for (const physical of KEYS) {
  register(physical.key, physical, false);
  if (physical.shiftKey) register(physical.shiftKey, physical, true);
}
for (const [alias, code] of Object.entries(ALIASES)) BY_NAME.set(alias, /** @type {any} */ (BY_NAME.get(code)));

/**
 * Look a key up by `KeyboardEvent.key` ("a", "A", "ArrowLeft", " ", "!"), by
 * `KeyboardEvent.code` ("KeyA", "Space", "Digit1") or by a common alias ("Esc", "Cmd").
 * @param {string} name
 * @returns {{ physical: PhysicalKey, shifted: boolean } | undefined} `shifted` is true when
 *   the name is the Shift-level character of the key ("A", "!")
 */
export function lookupKey(name) {
  return BY_NAME.get(name);
}

/**
 * Normalise a modifier name ("Cmd", "ctrl", "Shift") to "Alt" | "Control" | "Meta" | "Shift".
 * @param {string} name
 * @returns {string | undefined}
 */
export function modifierName(name) {
  const found = BY_NAME.get(name) ?? BY_NAME.get(name[0]?.toUpperCase() + name.slice(1).toLowerCase());
  return found?.physical.modifier;
}

/** Names a person might try, for error messages. */
export function knownKeyNames() {
  return 'letters ("a"), digits, punctuation, "Enter", "Escape", "Tab", "Backspace", "Delete", "Space", ' +
    '"ArrowLeft/Right/Up/Down", "Home", "End", "PageUp", "PageDown", "F1".."F12", "Shift", "Control", "Alt", "Meta", ' +
    'or a KeyboardEvent.code such as "KeyZ"';
}
