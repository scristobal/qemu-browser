# NixOS with a Wayland desktop. Everything in it comes from the same Nixpkgs as this project.
{ pkgs, nixpkgs }:
let
  nixos = (nixpkgs.lib.nixosSystem { modules = [ { nixpkgs.pkgs = pkgs; } ./system.nix ]; }).config;
  system = nixos.system.build.toplevel;
in
{
  name = "NixOS";
  about = "Linux ${pkgs.linux_latest.version} with LXQt ${pkgs.lxqt.lxqt-session.version} on Wayland";
  # The page starts from the saved memory, so the disk doesn't need a boot loader.
  disk = pkgs.runCommand "nixos-disk" { nativeBuildInputs = [ pkgs.erofs-utils ]; closure = pkgs.closureInfo { rootPaths = [ system ]; }; } ''
    mkdir store; xargs -I% -P8 cp -a % store < $closure/store-paths
    mkfs.erofs -T0 --all-root -b4096 $out store
  '';
  args = [
    "-vga" "none" "-device" "virtio-gpu-pci,xres=1280,yres=800" "-device" "virtio-tablet-pci"
    "-device" "virtio-blk-pci,drive=disk" "-device" "virtio-rng-pci"
  ];
  boot = [ "-kernel" "${system}/kernel" "-initrd" "${system}/initrd" "-append" "init=${system}/init ${toString nixos.boot.kernelParams}" ];
  steps = [
    { hear = "SERIAL READY"; }
    { pixel = [ 700 790 "edeceb" ]; }
    { still = [ 6 0 0 1100 800 ]; }                    # everything but the clock
    # Open the files once, so that the page has the program in memory.
    { run = "sync; echo 3 > /proc/sys/vm/drop_caches"; }
    { run = "tr '\\0' '\\n' < /proc/$(pgrep -f 'pcmanfm-qt --desktop' | head -n 1)/environ | grep -E '^(XDG|QT|WAYLAND|DBUS|PATH|SHELL|HOME|USER|LANG|LOCALE|TERMINFO)[A-Z_]*=[^ ]*$' > /run/env"; }
    { run = "runuser -u me -- env $(cat /run/env) pcmanfm-qt ~me"; }
    { still = [ 4 0 0 1100 800 ]; }
    { keys = [ "alt" "f4" ]; }
    { wait = 2; }
    # Fill the free memory with zeros, which aren't saved, so there is less to download.
    { run = "mkdir -p /mnt && mount -t tmpfs -o size=100% zeros /mnt && dd if=/dev/zero of=/mnt/zeros bs=1M count=$(($(sed -n 's/^MemFree: *\\([0-9]*\\).*/\\1/p' /proc/meminfo) / 1024 - 48)) 2>&1 | tail -n 1; umount /mnt; free -m"; }
    # Programs start slowly in the page, so a terminal is open already.
    { run = "cd ~me; runuser -u me -- env $(cat /run/env) setsid qterminal > /dev/null 2>&1 & sleep 5"; }
    { still = [ 4 0 0 1100 800 ]; }
    { type = "fastfetch\n"; }
    { still = [ 5 0 0 1100 800 ]; }
  ];
  # Sent to the shell on the serial port when the page continues the machine.
  wake = "date -s '@TIME@'";
}
