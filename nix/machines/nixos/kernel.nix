# Linux with only what this PC has, so that there is little to start and to download.
{ pkgs }:
let
  inherit (pkgs) lib;
  base = pkgs.linux_latest;
  options = lib.filter (o: o != "") (lib.splitString " " (lib.concatStringsSep " " [
    "64BIT SMP PRINTK TTY VT VT_CONSOLE UNIX98_PTYS SERIAL_8250 SERIAL_8250_CONSOLE MODULES MODULE_UNLOAD CC_OPTIMIZE_FOR_PERFORMANCE"
    "ACPI PCI PCI_MSI HPET_TIMER RTC_CLASS RTC_DRV_CMOS DMI DMIID NO_HZ_IDLE HIGH_RES_TIMERS PREEMPT_LAZY"
    "BLOCK BLK_DEV BLK_DEV_INITRD RD_ZSTD VIRTIO_MENU VIRTIO VIRTIO_PCI VIRTIO_BLK HW_RANDOM HW_RANDOM_VIRTIO"
    "MISC_FILESYSTEMS EROFS_FS EROFS_FS_XATTR OVERLAY_FS TMPFS TMPFS_POSIX_ACL TMPFS_XATTR DEVTMPFS DEVTMPFS_MOUNT PROC_FS SYSCTL SYSFS CONFIGFS_FS FUSE_FS AUTOFS_FS SHMEM MEMFD_CREATE"
    "CGROUPS CGROUP_SCHED FAIR_GROUP_SCHED CGROUP_PIDS CGROUP_FREEZER CGROUP_DEVICE MEMCG NAMESPACES UTS_NS IPC_NS USER_NS PID_NS NET_NS"
    "NET UNIX INET IPV6 PACKET NETDEVICES"
    "INPUT INPUT_EVDEV INPUT_KEYBOARD KEYBOARD_ATKBD SERIO SERIO_I8042 VIRTIO_INPUT INPUT_MISC INPUT_UINPUT"
    "DRM DRM_VIRTIO_GPU DRM_FBDEV_EMULATION FB FRAMEBUFFER_CONSOLE SOUND SND SND_PCI SND_INTEL8X0 SND_HRTIMER"
    "BINFMT_ELF BINFMT_SCRIPT MULTIUSER FUTEX FUTEX_PI EPOLL EVENTFD SIGNALFD TIMERFD POSIX_TIMERS AIO IO_URING FILE_LOCKING INOTIFY_USER FANOTIFY FHANDLE ADVISE_SYSCALLS MEMBARRIER RSEQ SYSVIPC POSIX_MQUEUE"
    "SECCOMP SECCOMP_FILTER BPF_SYSCALL CGROUP_BPF KEYS CRYPTO CRYPTO_USER_API_HASH CRYPTO_HMAC CRYPTO_SHA256"
  ]));
  modules = [ "DUMMY" ]; # NixOS wants a folder with modules
  configfile = pkgs.stdenv.mkDerivation {
    pname = "linux-config";
    inherit (base) version src;
    nativeBuildInputs = with pkgs; [ flex bison bc perl elfutils openssl python3 xz ];
    postPatch = "patchShebangs scripts";
    buildPhase = ''
      make ARCH=x86_64 tinyconfig
      ./scripts/kconfig/merge_config.sh -m .config ${pkgs.writeText "options" (lib.concatMapStrings (o: "CONFIG_${o}=y\n") options + lib.concatMapStrings (o: "CONFIG_${o}=m\n") modules)}
      make ARCH=x86_64 olddefconfig
      for o in ${toString options}; do grep -qx "CONFIG_$o=y" .config || { echo "not set: $o"; missing=1; }; done
      [ -z "$missing" ]
    '';
    installPhase = "cp .config $out";
    dontFixup = true;
  };
in
(pkgs.linuxManualConfig {
  inherit (base) version src modDirVersion;
  inherit configfile;
  config = lib.genAttrs (map (o: "CONFIG_${o}") options) (_: "y") // lib.genAttrs (map (o: "CONFIG_${o}") modules) (_: "m");
  kernelPatches = [
    # QEMU works on the queues of its devices in other threads. In WebAssembly ordinary
    # reads and writes promise nothing about their order there, unlike on a real PC, and
    # fences everywhere would be slow. So the drivers ask for the fences that they need.
    { name = "virtio-fences"; patch = ./virtio-fences.patch; }
    # Linux remembers about 10 letters for a desktop that is busy, and forgets what is
    # typed after that. This PC is slow enough for that to happen.
    { name = "input-buffer"; patch = ./input-buffer.patch; }
  ];
})
