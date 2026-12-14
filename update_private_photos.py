"""Copies photos/private/ onto the private-photos branch, so the live site and the app show them.

Run `py update_private_photos.py` after adding photos without permission, then push what it prints.
The main branch never holds these photos. Deleting the private-photos branch on GitHub takes them all
down (see before-publishing.md).
"""
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BRANCH = "private-photos"


def git(*args, **env):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True,
                          env={**os.environ, **env}).stdout.strip()


def main():
    with tempfile.TemporaryDirectory() as folder:
        index = str(Path(folder) / "index")
        git("add", "-f", "photos/private", GIT_INDEX_FILE=index)
        tree = git("write-tree", GIT_INDEX_FILE=index)
    try:
        parent = git("rev-parse", "--verify", "--quiet", f"refs/heads/{BRANCH}")
    except subprocess.CalledProcessError:
        parent = ""
    if parent and git("rev-parse", f"{parent}^{{tree}}") == tree:
        print("The private-photos branch already matches photos/private/.")
        return
    commit = git("commit-tree", tree, *(["-p", parent] if parent else []), "-m", "private photos")
    git("update-ref", f"refs/heads/{BRANCH}", commit)
    count = len(git("ls-tree", "-r", "--name-only", BRANCH).splitlines()) - 1
    print(f"Updated the private-photos branch: {count} photos. To put them online, run:")
    print(f"  git push origin {BRANCH}")


if __name__ == "__main__":
    main()
