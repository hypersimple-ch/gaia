#!/usr/bin/env python3
"""Unmodified pinned native SQL functions, real disposable PostgreSQL, reduced schema.
Not a full Hindsight installation/API/job, extraction, semantic recall or purge test.
No remote inference. SOURCE_DIR and DATABASE_URL must point to disposable resources.
"""
from __future__ import annotations
import ast
import asyncio
import hashlib
import json
import os
from pathlib import Path
import subprocess
import types
import uuid
from datetime import datetime, timezone
import asyncpg

PIN = 'f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24'
ROOT = Path(os.environ['SOURCE_DIR'])
assert subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip() == PIN
BASE = ROOT / 'hindsight-api-slim/hindsight_api/engine'
ns = {'uuid': uuid, 'datetime': datetime}

def native(relative, names):
    path = BASE / relative
    data = path.read_bytes()
    tree = ast.parse(data, filename=str(path))
    selected = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names:
            assert not node.decorator_list
            selected.append(node)
    assert {n.name for n in selected} == set(names)
    module = ast.Module(body=[ast.ImportFrom(module='__future__', names=[ast.alias(name='annotations')], level=0), *selected], type_ignores=[])
    exec(compile(ast.fix_missing_locations(module), str(path), 'exec'), ns)
    print(json.dumps({'source': relative, 'sha256': hashlib.sha256(data).hexdigest(), 'functions': names}))

native('memories/pg/consolidation.py', ['lock_live_memory_ids', 'memories_changed_since'])
native('memories/pg/engine_curation.py', ['delete_memory'])
native('db/ops_postgresql.py', ['delete_unit_links'])
native('consolidation/consolidator.py', ['_filter_live_source_memories'])
# Only delegates: neither fabricates DB results nor replaces native SQL.
class NativeStore:
    async def lock_live_memory_ids(self, **kwargs):
        return await ns['lock_live_memory_ids'](**kwargs)
ns['get_memories'] = NativeStore
ns['fq_table'] = lambda name: f'probe.{name}'
ops = types.SimpleNamespace()
ops.delete_unit_links = types.MethodType(ns['delete_unit_links'], ops)

async def run():
    a = await asyncpg.connect(os.environ['DATABASE_URL'])
    b = await asyncpg.connect(os.environ['DATABASE_URL'])
    observer = await asyncpg.connect(os.environ['DATABASE_URL'])
    try:
        await a.execute('CREATE SCHEMA probe')
        await a.execute('CREATE TABLE probe.memory_units (id uuid PRIMARY KEY, bank_id text NOT NULL, text text NOT NULL, updated_at timestamptz NOT NULL)')
        await a.execute('CREATE TABLE probe.memory_links (from_unit_id uuid, to_unit_id uuid, bank_id text, link_type text, entity_id uuid)')
        first = uuid.UUID('00000000-0000-0000-0000-000000000001')
        keep = uuid.UUID('00000000-0000-0000-0000-000000000002')
        initial = datetime(2026, 11, 1, tzinfo=timezone.utc)
        for mid, text in [(first, 'Preference: informal. Code SAPHIR-742.'), (keep, 'Keep: project Boreal deadline December.')]:
            await a.execute('INSERT INTO probe.memory_units VALUES ($1,$2,$3,$4)', mid, 'personal', text, initial)
        await a.execute("INSERT INTO probe.memory_links VALUES ($1,$2,'personal','semantic',NULL)", first, keep)
        # A suspended reader's old updated_at is held in Python; mutation commits first.
        await b.execute("UPDATE probe.memory_units SET text='Preference: formal (manual correction)', updated_at=$2 WHERE id=$1", first, datetime(2026,11,2,tzinfo=timezone.utc))
        async with a.transaction():
            changed = await ns['memories_changed_since'](conn=a, fq_table=ns['fq_table'], bank_id='personal', read_at={str(first): initial, str(keep): initial})
        assert changed == [str(first)], changed
        print(json.dumps({'case': 'suspended_read_then_correction', 'changed_ids': changed, 'text': await a.fetchval('SELECT text FROM probe.memory_units WHERE id=$1', first)}))
        # Check the native FOR SHARE guard truly blocks a later mutation until commit.
        tx = a.transaction()
        await tx.start()
        live = await ns['lock_live_memory_ids'](conn=a, fq_table=ns['fq_table'], bank_id='personal', unit_ids=[first])
        assert live == {str(first)}
        mutation = asyncio.create_task(b.execute("UPDATE probe.memory_units SET text='later write' WHERE id=$1", first))
        blocked = False
        # Bounded scheduling allowance, not the correctness predicate: PG reports the lock.
        for _ in range(200):
            blocked = await observer.fetchval("SELECT wait_event_type='Lock' FROM pg_stat_activity WHERE pid=$1", b.get_server_pid())
            if blocked:
                break
            await asyncio.sleep(0.01)
        assert blocked is True and not mutation.done()
        await tx.commit()
        result = await asyncio.wait_for(mutation, 5)
        assert result == 'UPDATE 1'
        print(json.dumps({'case': 'native_share_lock', 'postgres_wait_event_type': 'Lock', 'mutation_after_commit': result}))
        # Raw native deletion only: outer engine derivative sweep is deliberately NOT claimed.
        async with b.transaction():
            deleted = await ns['delete_memory'](conn=b, ops=ops, fq_table=ns['fq_table'], bank_id='personal', unit_id=str(first))
        rows = await a.fetch('SELECT id,text FROM probe.memory_units ORDER BY id')
        assert deleted == str(first) and [(r['id'], r['text']) for r in rows] == [(keep, 'Keep: project Boreal deadline December.')]
        assert await a.fetchval('SELECT count(*) FROM probe.memory_links') == 0
        print(json.dumps({'case': 'native_targeted_raw_delete', 'deleted_id': deleted, 'remaining': [{'id': str(r['id']), 'text': r['text']} for r in rows], 'links': 0}))
        async with a.transaction():
            none_left = await ns['_filter_live_source_memories'](a, 'personal', [first])
            mixed = await ns['_filter_live_source_memories'](a, 'personal', [first, keep])
        assert none_left == [] and mixed == [keep]
        print(json.dumps({'case': 'late_source_filter', 'all_deleted': none_left, 'mixed_surviving_ids': [str(v) for v in mixed], 'limit': 'filter preserves survivor; semantic observation text and full apply path NOT exercised'}))
        print(json.dumps({'result': 'PASS', 'boundary': 'native SQL mechanisms on reduced schema; no API, AI, derived writes, replay, OFF or backup qualification'}))
    finally:
        await a.execute('DROP SCHEMA IF EXISTS probe CASCADE')
        await a.close()
        await b.close()
        await observer.close()

asyncio.run(run())
