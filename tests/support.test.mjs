import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createChromeMock } from './fixtures/chrome-mock.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadSupport() {
  return import('../src/lib/support.ts');
}

function withChromeMock(initialStorage) {
  const mock = createChromeMock(initialStorage);
  const prevChrome = globalThis.chrome;
  globalThis.chrome = mock.chrome;
  return {
    mock,
    restore() {
      if (prevChrome === undefined) delete globalThis.chrome;
      else globalThis.chrome = prevChrome;
    },
  };
}

test('legacy_entitlement_flags_unlock_the_same_ui', async () => {
  const support = await loadSupport();

  assert.equal(typeof support.isSupporterActive, 'function', 'isSupporterActive must be exported');
  assert.equal(typeof support.isValidSupporterCode, 'function', 'isValidSupporterCode must be exported');

  // Helper truth table
  assert.equal(support.isSupporterActive(true, false), true);
  assert.equal(support.isSupporterActive(false, true), true);
  assert.equal(support.isSupporterActive(true, true), true);
  assert.equal(support.isSupporterActive(false, false), false);
  assert.equal(support.isSupporterActive(undefined, undefined), false);

  // Code check: trimmed + case-insensitive
  assert.equal(support.isValidSupporterCode('RADIOX-SUPPORTER'), true);
  assert.equal(support.isValidSupporterCode('  radiox-supporter  '), true);
  assert.equal(support.isValidSupporterCode('RadioX-Supporter'), true);
  assert.equal(support.isValidSupporterCode('WRONG-CODE'), false);
  assert.equal(support.isValidSupporterCode(''), false);

  // getSupportState reflects both legacy top-level flag and settings flag
  const cases = [
    { storage: { supporter: true, settings: { supporter: false } }, expected: true },
    { storage: { supporter: false, settings: { supporter: true } }, expected: true },
    { storage: { supporter: true, settings: { supporter: true } }, expected: true },
    { storage: { supporter: false, settings: { supporter: false } }, expected: false },
  ];

  for (const c of cases) {
    const env = withChromeMock(c.storage);
    try {
      const state = await support.getSupportState();
      assert.equal(state.supporter, c.expected);
    } finally {
      env.restore();
    }
  }

  // Verify SettingsSheet and RecentList both wire through isSupporterActive
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/sections/SettingsSheet.tsx'), 'utf8');
  const recentSrc = fs.readFileSync(path.join(ROOT, 'src/sections/RecentList.tsx'), 'utf8');
  assert.match(settingsSrc, /isSupporterActive\(/);
  assert.match(settingsSrc, /isValidSupporterCode\(/);
  assert.match(settingsSrc, /getSupportState\(/);
  assert.match(recentSrc, /isSupporterActive\(/);
  assert.match(recentSrc, /useTrackLog\(supporter\)/);
  assert.match(recentSrc, /shouldShowTipRow\(/);
});

test('free_sees_50_supporter_exports_200', async () => {
  const support = await loadSupport();

  assert.equal(support.FREE_TRACK_LOG_LIMIT, 50);
  assert.equal(support.MAX_TRACK_LOG_BUFFER, 200);

  // Supporter hides tip row even above threshold
  assert.equal(
    support.shouldShowTipRow({
      sessionCount: 20,
      listenSeconds: 7200,
      supportPromptState: 'pending',
      supporter: true,
    }),
    false,
  );

  // Free user sees tip row only when threshold met and not dismissed
  assert.equal(
    support.shouldShowTipRow({
      sessionCount: 10,
      listenSeconds: 3600,
      supportPromptState: 'pending',
      supporter: false,
    }),
    true,
  );
  assert.equal(
    support.shouldShowTipRow({
      sessionCount: 10,
      listenSeconds: 3600,
      supportPromptState: 'dismissed',
      supporter: false,
    }),
    false,
  );
});

test('review_dismissal_persists', async () => {
  const support = await loadSupport();

  // Below threshold -> hidden
  {
    const env = withChromeMock({ rx_sessionCount: 3, rx_listenSeconds: 1200 });
    try {
      assert.equal(await support.shouldShowReviewPrompt(), false);
    } finally {
      env.restore();
    }
  }

  // At threshold -> shown, then dismissed -> stays hidden
  {
    const env = withChromeMock({ rx_sessionCount: 4, rx_listenSeconds: 1200 });
    try {
      assert.equal(await support.shouldShowReviewPrompt(), true);
      await support.dismissReviewPrompt();
      assert.equal(env.mock.store.rx_reviewPromptState, 'dismissed');
      assert.equal(await support.shouldShowReviewPrompt(), false);
    } finally {
      env.restore();
    }
  }

  // Mark reviewed -> stays hidden
  {
    const env = withChromeMock({ rx_sessionCount: 10, rx_listenSeconds: 5000 });
    try {
      assert.equal(await support.shouldShowReviewPrompt(), true);
      await support.markReviewed();
      assert.equal(env.mock.store.rx_reviewPromptState, 'reviewed');
      assert.equal(await support.shouldShowReviewPrompt(), false);
    } finally {
      env.restore();
    }
  }
});

test('owned_copy_has_no_inaccurate_or_policy_violating_claims', () => {
  const files = [
    'src/sections/SettingsSheet.tsx',
    'src/sections/RecentList.tsx',
    'src/components/ReviewPromptBanner.tsx',
    'README.md',
    'store-site/index.html',
    'store-site/feedback.html',
    'store-assets/LISTING.md',
    'store-assets/posts.md',
    'store-assets/GROWTH.md',
    'welcome.html',
  ];

  const forbidden = [
    /unlimited track/i,
    /10-band/i,
    /10\s+(?:audio\s+|genre\s+|eq\s+)?presets/i,
    /rate\s*5/i,
  ];

  const hits = [];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    // For LISTING.md short summary, skip only the mirrored manifest.json line if needed;
    // none of these forbidden patterns appear in manifest.json description anyway.
    for (const re of forbidden) {
      const m = content.match(re);
      if (m) hits.push(`${rel}: matched ${re} -> "${m[0]}"`);
    }
  }

  assert.deepEqual(hits, []);

  // Verify neutral Review RadioX CTA and honest supporter copy
  const bannerSrc = fs.readFileSync(path.join(ROOT, 'src/components/ReviewPromptBanner.tsx'), 'utf8');
  assert.match(bannerSrc, /Review RadioX/);
  assert.match(bannerSrc, /openExternal\(/);

  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/sections/SettingsSheet.tsx'), 'utf8');
  assert.match(settingsSrc, /Supporters can view and export up to 200 recent tracks\./);

  const recentSrc = fs.readFileSync(path.join(ROOT, 'src/sections/RecentList.tsx'), 'utf8');
  assert.match(recentSrc, /up to 200 recent tracks \+ CSV export/);
});
