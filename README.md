# The Forest No Nudity

Close The Forest and double-click **Install.cmd**. The installer defaults to
`D:\games\The Forest`. It supports the desktop, 32-bit and VR data folders
from the inspected installation. It uses Node.js and 7-Zip, both of which were
present on this PC.

Once installation completes, launch the game normally. To restore the original
files, close the game and double-click **Uninstall.cmd**. The installer keeps the
originals beside the modified files with a `.forest-no-nudity.original` suffix.
Keep these backups until you uninstall.

The patch hides the identified female cannibal, mutant, hanging-body and cave-body
meshes, including the lawyer and endgame corpse piles. Some enemies can be
harder to see in combat because the targeted body meshes are invisible. Other
players need their own patch to see the same changes. The game still contains
violence and gore.

The installer checks the input and output against SHA-256 hashes from the
inspected build. The asset patch and restore procedure were tested on copies.
Full in-game coverage, cutscenes and VR rendering remain unverified.

For a read-only compatibility check, run `node forest-no-nudity.cjs preview`
from this folder. To use a different game folder, pass its path after the
command, or drag the folder onto Install.cmd or Uninstall.cmd.
