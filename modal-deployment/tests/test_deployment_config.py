"""Deploy settings the web app and the token check depend on. A passthrough decorator
would otherwise hide, for example, a dropped secret (which turns token checks off)."""

from pathlib import Path


def test_app_and_endpoint_names(modal_app, fake_modal):
    # Together these make up the public URL of the web endpoint
    assert fake_modal.app_name == "marker-pdf-converter"
    assert modal_app.create_app.__name__ == "create_app"


def test_web_function_has_the_token_secret(modal_app):
    options = modal_app.create_app.modal_options
    assert options["secrets"] == ["secret:ilovemd-modal-token"]


def test_gpu_cost_limits(modal_app):
    for reader, gpu, limit in (
        (modal_app.PageReader, "L40S", 4),
        (modal_app.SparePageReader, "A10", 2),
    ):
        options = reader.modal_options
        # One type each, so that a slow start of one doesn't hold up the other
        assert options["gpu"] == gpu
        assert options["max_containers"] == limit
        assert options["scaledown_window"] == 20
        assert reader.concurrency == {"max_inputs": 64}
        # Without the snapshot, each new GPU container costs 3 minutes
        assert options["enable_memory_snapshot"]
        assert options["experimental_options"] == {"enable_gpu_snapshot": True}


def test_converter_has_no_gpu(modal_app):
    options = modal_app.convert_pdf.modal_options
    assert "gpu" not in options
    assert options["timeout"] == 7200
    # One PDF per container, so that a crash stops only that one
    assert not hasattr(modal_app.convert_pdf, "concurrency")


def test_only_the_gpu_may_run_anywhere(modal_app):
    assert modal_app.convert_pdf.modal_options["region"] == "us-east"
    assert modal_app.create_app.modal_options["region"] == "us-east"
    assert "region" not in modal_app.PageReader.modal_options


def test_web_container_answers_several_requests_at_once(modal_app):
    assert modal_app.create_app.concurrency == {"max_inputs": 50}


def test_rate_limits_dict(fake_modal, modal_app):
    assert list(fake_modal.dicts) == ["ilovemd-rate-limits"]


def test_images_ship_the_backend_package(modal_app):
    assert modal_app.convert_pdf.modal_options["image"] is modal_app.converter_image
    assert modal_app.create_app.modal_options["image"] is modal_app.web_image
    # Modal only packages modal_app.py by itself
    assert modal_app.PageReader.modal_options["image"] is modal_app.reader_image
    assert modal_app.reader_image.python_sources == ["marker_backend"]
    assert modal_app.converter_image.python_sources == ["marker_backend"]
    assert modal_app.web_image.python_sources == ["marker_backend"]


def test_image_packages_are_pinned(modal_app):
    for image, package in ((modal_app.converter_image, "marker-pdf"), (modal_app.web_image, "fastapi")):
        lines = Path(image.requirements).read_text().splitlines()
        packages = [line for line in lines if line and not line.startswith("#")]
        assert any(line.startswith(f"{package}==") for line in packages)
        assert all("==" in line for line in packages)


def test_reader_image_has_the_model(modal_app):
    image = modal_app.reader_image
    assert image.base == modal_app.VLLM_IMAGE
    tokenizer, download = image.commands
    assert tokenizer.endswith(f"transformers=={modal_app.TRANSFORMERS_VERSION}")
    assert f"--revision {modal_app.SURYA_REVISION}" in download
    assert "--local-dir /models/surya" in download
    assert modal_app.VLLM_COMMAND[2] == "/models/surya"
    # Needed to sleep before a memory snapshot
    assert image.variables["VLLM_SERVER_DEV_MODE"] == "1"
    assert "--enable-sleep-mode" in modal_app.VLLM_COMMAND
