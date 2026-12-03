// One runnable check for the pure extraction logic. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domainOfText, isGoogleInternal } from './dist/index.js';

test('domainOfText pulls a hostname out of <cite>-style text', () => {
  assert.equal(domainOfText('https://en.wikipedia.org › wiki › Cat'), 'en.wikipedia.org');
  assert.equal(domainOfText('www.example.com'), 'example.com');
  assert.equal(domainOfText('https://iimcat.ac.in'), 'iimcat.ac.in');
  assert.equal(domainOfText('https://www.britannica.com › animal › Cat'), 'britannica.com');
  assert.equal(domainOfText('26.2L+ views · 1 year ago'), null);
  assert.equal(domainOfText(null), null);
});

test('isGoogleInternal flags Google chrome but not real results', () => {
  assert.equal(isGoogleInternal(new URL('https://www.google.com/search?q=cat')), true);
  assert.equal(isGoogleInternal(new URL('https://www.google.com/goto?url=x')), true);
  assert.equal(isGoogleInternal(new URL('https://www.google.com/maps')), true);
  assert.equal(isGoogleInternal(new URL('https://consent.google.com/m')), true);
  assert.equal(isGoogleInternal(new URL('https://www.gstatic.com/x.png')), true);
  assert.equal(isGoogleInternal(new URL('https://en.wikipedia.org/wiki/Cat')), false);
  assert.equal(isGoogleInternal(new URL('https://www.google.com/')), false); // organic result to Google itself
  assert.equal(isGoogleInternal(new URL('https://iimcat.ac.in/')), false);
});
