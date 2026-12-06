import pytest

from app.config import Settings


def production_settings(**changes):
    values = dict(
        environment="production",
        secret_key="controlled-test-key-at-least-32-characters",
        database_url="postgresql://db.invalid/test?sslmode=verify-full",
        celery_task_always_eager=False,
        openai_outbound_enabled=False,
        openai_video_generation_enabled=False,
        object_storage_backend="s3",
        object_storage_bucket="controlled-fixture",
        cors_origins=["https://app.example.test"],
    )
    return Settings(_env_file=None, **(values | changes))


def test_production_never_uses_application_disk_for_permanent_files():
    with pytest.raises(RuntimeError, match="permanent files"):
        production_settings(object_storage_backend="local").validate_for_startup()
    production_settings().validate_for_startup()


@pytest.mark.parametrize(
    "origins",
    [["*"], ["http://localhost:3000"], ["https://app.example.test/path"], ["https://user:password@app.example.test"]],
)
def test_production_cors_requires_explicit_secure_origins(origins):
    with pytest.raises(RuntimeError, match="CORS"):
        production_settings(cors_origins=origins).validate_for_startup()


@pytest.mark.parametrize("flag", ["clicko_dev_mode", "clicko_local_owner_mode"])
def test_production_forbids_local_access_bypasses(flag):
    with pytest.raises(RuntimeError, match="forbidden in production"):
        production_settings(**{flag: True}).validate_for_startup()


@pytest.mark.parametrize("mode", ["", "?sslmode=disable", "?sslmode=require", "?sslmode=verify-full&sslmode=disable"])
def test_production_requires_verified_database_tls(mode):
    with pytest.raises(RuntimeError, match="sslmode=verify-full"):
        production_settings(database_url="postgresql://db.invalid/test" + mode).validate_for_startup()
