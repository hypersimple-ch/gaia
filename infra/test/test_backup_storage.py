import importlib.util
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import boto3
from botocore.stub import Stubber

spec = importlib.util.spec_from_file_location(
    'gaia_backup_storage', Path(__file__).resolve().parents[1] / 'tenant-backup-s3.py')
storage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(storage)

BUCKET = 'gaia-backup-' + 'a' * 32
NAMESPACE = 'b' * 64
ENVIRONMENT = {'GAIA_BACKUP_BUCKET': BUCKET, 'GAIA_BACKUP_REGION': 'gva2',
               'AWS_ACCESS_KEY_ID': 'fixture', 'AWS_SECRET_ACCESS_KEY': 'fixture'}


class BackupStorageTest(unittest.TestCase):
    def setUp(self):
        client = boto3.client('s3', region_name='gva2', aws_access_key_id='fixture', aws_secret_access_key='fixture')
        self.stub = self.enterContext(Stubber(client))
        self.enterContext(patch.object(storage.boto3, 'client', return_value=client))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT))

    def add_policy(self, *, days=30, prefix='gaia/'):
        self.stub.add_response('get_bucket_versioning', {}, {'Bucket': BUCKET})
        self.stub.add_response('get_bucket_lifecycle_configuration', {'Rules': [
            {'Status': 'Enabled', 'Filter': {'Prefix': prefix}, 'Expiration': {'Days': days}},
        ]}, {'Bucket': BUCKET})

    def test_exact_expiration_is_accepted(self):
        self.add_policy()
        storage.run('validate', NAMESPACE)
        self.stub.assert_no_pending_responses()

    def test_longer_policy_and_other_prefix_are_rejected(self):
        for policy in ({'days': 90}, {'prefix': 'other/'}):
            with self.subTest(policy=policy):
                self.add_policy(**policy)
                with self.assertRaisesRegex(ValueError, '30-day'):
                    storage.run('validate', NAMESPACE)
                self.stub.assert_no_pending_responses()

    def test_enabled_and_suspended_versioning_are_rejected(self):
        for state in ('Enabled', 'Suspended'):
            with self.subTest(state=state):
                self.stub.add_response('get_bucket_versioning', {'Status': state}, {'Bucket': BUCKET})
                with self.assertRaisesRegex(ValueError, 'never have been versioned'):
                    storage.run('validate', NAMESPACE)
                self.stub.assert_no_pending_responses()

    def test_another_namespace_cannot_be_deleted(self):
        with self.assertRaisesRegex(ValueError, 'tenant backup name'):
            storage.run('delete', NAMESPACE, f'{"c" * 64}-1796050000.dump')
