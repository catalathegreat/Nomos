import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { applyOp, makeProfile, newSessionData, normalizeSettings, upgradeSession } from '../../server/ops.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION, HttpError } from '../../server/routes.js';
import { sessionFromTemplate, templateFromSession, templateImport } from '../../server/template.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const admin = () => makeProfile({ username: 'admin', displayName: 'Admin', role: 'admin', passHash: HASH });
const baseProject = (extra = {}) => ({
  format: PROJECT_FORMAT,
  version: PROJECT_VERSION,
  name: 'Project',
  nameEn: 'Project',
  profiles: [{ username: 'admin', role: 'admin', passHash: HASH }],
  ...extra,
});

test('settings keeps absent-era saves byte-identical while normalizing explicit era', () => {
  const modern = normalizeSettings({ era: 'modern' });
  assert.equal(modern.era, 'modern');
  assert.equal(normalizeSettings({ era: 'ancient' }).era, 'ancient');
  assert.equal(Object.hasOwn(normalizeSettings({ era: 'invalid' }), 'era'), false);

  const legacy = newSessionData({ name: 'Legacy' });
  const before = JSON.stringify(legacy);
  assert.equal(JSON.stringify(upgradeSession(JSON.parse(before), () => {})), before);
});

test('new sessions use an explicit ancient era and start date only when requested', () => {
  const modern = newSessionData({ name: 'Modern' });
  assert.equal(Object.hasOwn(modern.settings, 'era'), false);
  assert.equal(Object.hasOwn(modern.settings, 'gameDate'), false);
  assert.equal(newSessionData({ name: 'Explicit modern', era: 'modern' }).settings.era, 'modern');

  const ancient = newSessionData({ name: 'Ancient', era: 'ancient' });
  assert.equal(ancient.settings.era, 'ancient');
  assert.equal(ancient.settings.gameDate, '2201-01-01');
});

test('project and template persistence retain era while legacy imports remain modern', () => {
  const ancient = sessionFromProject(baseProject({ settings: { era: 'ancient', gameDate: '2202-03-04' } }));
  assert.equal(ancient.settings.era, 'ancient');
  assert.equal(ancient.settings.gameDate, '2202-03-04');
  assert.equal(sessionFromProject(baseProject({ settings: { era: 'ancient' } })).settings.gameDate, '2201-01-01');
  assert.equal(Object.hasOwn(sessionFromProject(baseProject({ settings: {} })).settings, 'era'), false);

  const source = newSessionData({ name: 'Ancient source', era: 'ancient' });
  const template = templateFromSession(source).doc;
  assert.equal(template.settings.era, 'ancient');
  const copied = sessionFromTemplate(template, { name: 'Copy', nameEn: 'Copy', admin: admin() });
  assert.equal(copied.settings.era, 'ancient');
  assert.equal(copied.settings.gameDate, '2201-01-01');
});

test('invalid era is rejected by session creation, project import, and template import', async () => {
  const db = { count: () => 0, storedCount: () => 0, root: null, add: () => {}, save: () => {} };
  const app = express();
  app.use('/api', (await import('../../server/routes.js')).createRoutes({ db, realtime: null, mymaps: null }));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Invalid era', adminUsername: 'admin', adminPassword: 'a-valid-password', era: 'future',
      }),
    });
    assert.equal(response.status, 400);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }

  assert.throws(() => sessionFromProject(baseProject({ settings: { era: 'future' } })), (err) => err instanceof HttpError && err.status === 400);
  await assert.rejects(templateImport({ body: {
    project: { format: PROJECT_FORMAT, version: 2, template: true, name: 'Template', settings: { era: 'future' } },
    template: { name: 'Template copy', adminUsername: 'admin', adminPassword: 'a-valid-password' },
  } }, {}, { HttpError }), (err) => err instanceof HttpError && err.status === 400);
});

test('session:update blocks era changes after any map content exists but allows an empty session', () => {
  for (const content of [
    { layers: [{ id: 'l_existing' }] },
    { items: [{ id: 'i_existing' }] },
    { countries: { LB: {} } },
  ]) {
    const session = newSessionData({ name: 'Mapped', admin: admin() });
    Object.assign(session, content);
    assert.throws(() => applyOp(session, session.profiles[0], {
      kind: 'session:update', patch: { settings: { era: 'ancient' } },
    }), /era/i);
  }

  const empty = newSessionData({ name: 'Empty', admin: admin() });
  applyOp(empty, empty.profiles[0], { kind: 'session:update', patch: { settings: { era: 'ancient' } } });
  assert.equal(empty.settings.era, 'ancient');
});

test('session:update rejects invalid era values', () => {
  const session = newSessionData({ name: 'Invalid era', admin: admin() });
  assert.throws(() => applyOp(session, session.profiles[0], {
    kind: 'session:update', patch: { settings: { era: 'future' } },
  }), (err) => err.name === 'OpError' && err.messageEn === 'The era is invalid');
});

test('snapshot and backup restore preserve era data', () => {
  const session = newSessionData({ name: 'Ancient restore', era: 'ancient', admin: admin() });
  applyOp(session, session.profiles[0], { kind: 'snapshot:create', name: 'Ancient', nameEn: 'Ancient' });
  const snapshot = session.snapshots.at(-1);
  assert.equal(snapshot.data.era, 'ancient');

  applyOp(session, session.profiles[0], { kind: 'session:update', patch: { settings: { era: 'modern' } } });
  applyOp(session, session.profiles[0], { kind: 'snapshot:restore', id: snapshot.id });
  assert.equal(session.settings.era, 'ancient');

  const empty = newSessionData({ name: 'Ancient empty', era: 'ancient', admin: admin() });
  applyOp(empty, empty.profiles[0], { kind: 'snapshot:create', name: 'Ancient', nameEn: 'Ancient' });
  const saved = empty.snapshots.at(-1);
  applyOp(empty, empty.profiles[0], { kind: 'session:update', patch: { settings: { era: 'modern' } } });
  applyOp(empty, empty.profiles[0], { kind: 'snapshot:restore', id: saved.id });
  assert.equal(empty.settings.era, 'ancient');

  const backupData = { ...saved.data, era: 'ancient', gameDate: '2201-01-01' };
  applyOp(empty, empty.profiles[0], { kind: 'session:update', patch: { settings: { era: 'modern' } } });
  applyOp(empty, empty.profiles[0], { kind: 'backup:restore', id: '20261225-120000-000' }, {
    backup: { id: '20261225-120000-000', createdAt: 1, data: backupData },
  });
  assert.equal(empty.settings.era, 'ancient');
  assert.equal(empty.settings.gameDate, '2201-01-01');
});

test('ancient session survives upgrade without changing its era or date', () => {
  const ancient = newSessionData({ name: 'Ancient', era: 'ancient' });
  const serialized = JSON.stringify(ancient);
  assert.equal(JSON.stringify(upgradeSession(JSON.parse(serialized), () => {})), serialized);
});
