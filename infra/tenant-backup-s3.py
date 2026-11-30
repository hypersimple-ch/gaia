"""Tenant-scoped storage for the hosted backup unit (Ubuntu python3-boto3)."""
import os
import re
import shutil
import sys
from contextlib import closing

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

MAX_ARCHIVE_BYTES = 5_000_000_000  # Single PUT; no persistent multipart fragments.


def run(operation, namespace, *args):
    bucket = os.environ['GAIA_BACKUP_BUCKET']
    region = os.environ['GAIA_BACKUP_REGION']
    if not re.fullmatch(r'gaia-backup-[a-f0-9]{32}', bucket) or region not in {'gva1', 'gva2'}:
        raise ValueError('Invalid Swiss backup storage configuration.')
    if not re.fullmatch(r'[a-f0-9]{64}', namespace):
        raise ValueError('Invalid backup namespace.')
    s3 = boto3.client('s3', region_name=region, endpoint_url=f'https://s3.{region}.infomaniak.cloud',
                      aws_access_key_id=os.environ['AWS_ACCESS_KEY_ID'],
                      aws_secret_access_key=os.environ['AWS_SECRET_ACCESS_KEY'],
                      config=Config(s3={'addressing_style': 'path'}, connect_timeout=8, read_timeout=30,
                                    retries={'mode': 'standard', 'total_max_attempts': 3}))
    if operation == 'validate':
        version = s3.get_bucket_versioning(Bucket=bucket)
        if set(version) - {'ResponseMetadata'}:
            raise ValueError('Backup bucket must never have been versioned.')
        rules = s3.get_bucket_lifecycle_configuration(Bucket=bucket).get('Rules', [])
        if len(rules) != 1:
            raise ValueError('Missing dedicated 30-day backup lifecycle.')
        rule = {key: value for key, value in rules[0].items() if key != 'ID'}
        required = {'Status': 'Enabled', 'Expiration': {'Days': 30}}
        if rule not in ({**required, 'Filter': {'Prefix': 'gaia/'}}, {**required, 'Prefix': 'gaia/'}):
            raise ValueError('Missing dedicated 30-day backup lifecycle.')
        return
    if operation == 'list':
        for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix=f'gaia/{namespace}-'):
            for item in page.get('Contents', []):
                print(item['Key'].removeprefix('gaia/'))
        return
    name = args[0]
    if not re.fullmatch(rf'{namespace}-[1-9][0-9]{{9}}\.dump', name):
        raise ValueError('Invalid tenant backup name.')
    request = {'Bucket': bucket, 'Key': f'gaia/{name}'}
    if operation == 'delete':
        s3.delete_object(**request)
    elif operation == 'put':
        size = os.stat(args[1]).st_size
        if size > MAX_ARCHIVE_BYTES:
            raise ValueError('Backup exceeds single-object size limit.')
        with open(args[1], 'rb') as archive:
            s3.put_object(**request, Body=archive, ContentLength=size)
    elif operation == 'get':
        response = s3.get_object(**request)
        with closing(response['Body']) as body:
            if response['ContentLength'] > MAX_ARCHIVE_BYTES:
                raise ValueError('Backup exceeds single-object size limit.')
            with open(args[1], 'xb') as archive:
                shutil.copyfileobj(body, archive, length=1024 * 1024)
    else:
        raise ValueError('Invalid backup storage action.')


if __name__ == '__main__':
    try:
        run(*sys.argv[1:])
    except ClientError as error:
        sys.exit(f'Swiss backup storage error: {error.operation_name} ({error.response["Error"]["Code"]}).')
    except BotoCoreError as error:
        sys.exit(f'Swiss backup storage error: {type(error).__name__}.')
    except (KeyError, ValueError, OSError) as error:
        sys.exit(f'Swiss backup storage error: {error}')
