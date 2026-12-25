# Starts each machine once, saves it with everything open, and cuts it into pieces that
# the page can load. To add one, write a file like haiku.nix and list it here.
{ pkgs, nixpkgs }:
let
  inherit (pkgs) lib;
  machines = [
    ({ id = "haiku"; } // import ./haiku.nix { inherit pkgs; })
    ({ id = "nixos"; } // import ./nixos { inherit pkgs nixpkgs; })
  ];
  # The same PC here and in the page, or it can't continue there. The page has room for
  # about 1500 MB of memory.
  pc = [
    "-M" "pc,vmport=on,pcspk-audiodev=sound" "-cpu" "max" "-m" "1024" "-nodefaults" "-no-reboot"
    "-serial" "chardev:serial" "-device" "AC97,audiodev=sound"
  ];
  build = m: pkgs.runCommand "machine-${m.id}"
    {
      nativeBuildInputs = [ pkgs.python3 pkgs.zstd ];
      machine = pkgs.writeText "${m.id}.json" (builtins.toJSON {
        qemu = "${pkgs.qemu}/bin/qemu-system-x86_64";
        disk = "${m.disk}";
        args = pc ++ m.args;
        inherit (m) boot steps;
      });
      passthru = {
        inherit (m) id disk;
        page = { inherit (m) id name about; args = pc ++ m.args; wake = m.wake or ""; hold = m.hold or 0; };
      };
    } ''
    # With --keep-failed, saved/screen.png shows where it stopped.
    python3 ${./snapshot.py} $machine saved
    mkdir $out; cp saved/screen.png $out
    python3 ${./chunks.py} saved/state $out state 4
    python3 ${./chunks.py} ${m.disk} $out disk 1
  '';
in
map build machines
