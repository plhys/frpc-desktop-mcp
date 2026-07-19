import os
import json
import logging
import requests

logging.basicConfig(level=logging.INFO)


def extract_client_releases():
    current_dir = os.path.dirname(os.path.abspath(__file__))
    json_file_path = os.path.join(current_dir, "client-releases.json")
    with open(json_file_path, "r", encoding="utf-8") as f:
        releases = json.load(f)

    checksums = {}
    for release in releases:
        for asset in release.get("assets", []):
            name = asset.get("name", "")
            # checksum list asset from upstream project
            if name.endswith("sha256_checksums.txt"):
                # keep remote URL as-is at runtime download time; local cache only
                pass
    output_file_path = os.path.join(current_dir, "client_all_sha256_checksums.json")
    logging.info("extract placeholder; use packaged checksums")
    if not os.path.exists(output_file_path):
        with open(output_file_path, "w", encoding="utf-8") as f:
            json.dump({}, f)


if __name__ == "__main__":
    extract_client_releases()
