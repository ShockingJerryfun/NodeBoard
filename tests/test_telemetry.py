"""Check the counters used in the resource overview and detail cards."""

from backend.probe import disk_bytes, io_rates, mount_info


def test_diskstats_only_counts_mounted_devices_once() -> None:
    rows = (
        "1 0 8:1 / / rw - ext4 /dev/sda1 rw\n"
        "2 1 8:1 /a /home rw - ext4 /dev/sda1 rw\n"
        "3 1 8:2 / /data rw - xfs /dev/sdb rw\n"
        "4 1 8:3 / /app rw - ext4 /dev/sdc rw"
    )
    mounts = mount_info(rows)
    assert set(mounts) == {"/", "/home", "/data"}
    assert mounts["/data"]["filesystem"] == "xfs"
    before = disk_bytes(
        "8 1 sda1 1 2 10 1 1 2 30 4\n8 2 sdb 0 0 0 0 0 0 0 0\n8 3 sdc 1 1 9 1 1 1 1 1", mounts
    )
    assert before == {"8:1": (5120, 15360), "8:2": (0, 0)}
    assert io_rates(before, {"8:1": (6144, 15872), "8:2": (512, 0)}, 2) == [768, 256]


def test_missing_or_reset_counters_are_not_reported_as_idle() -> None:
    assert io_rates({}, {}, 1) == [None, None]
    assert io_rates({"a": (10, 12)}, {"a": (0, 20)}, 2) == [None, 4]
    assert io_rates({"a": (10, 12)}, {"b": (12, 20)}, 2) == [None, None]
