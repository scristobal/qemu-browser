# The system on the disk: NixOS with LXQt on Wayland. LXQt draws everything without a
# graphics card, which this PC doesn't have.
{ config, lib, pkgs, ... }:
let
  # What startlxqtwayland does, except that it turns off the pointer of the graphics
  # card in every virtual machine. Here the browser draws that one, so it never lags.
  session = pkgs.writeShellScript "session" ''
    export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=LXQt:labwc:wlroots XDG_MENU_PREFIX=lxqt-
    export QT_QPA_PLATFORM=wayland QT_QPA_PLATFORMTHEME=lxqt QT_PLATFORM_PLUGIN=lxqt GDK_BACKEND=wayland
    export WLR_RENDERER=pixman XDG_CONFIG_DIRS=/etc/xdg:/run/current-system/sw/etc/xdg:/run/current-system/sw/share
    # LXQt prefers its own defaults to those in /etc.
    mkdir -p ~/Desktop ~/.config
    cp -r --no-preserve=mode ${./config}/. ~/.config
    systemctl --user import-environment XDG_SESSION_TYPE XDG_CURRENT_DESKTOP
    exec labwc -C /etc/xdg/labwc -S lxqt-session > /tmp/session.log 2>&1
  '';
  defaults = "${pkgs.lxqt.lxqt-wayland-session}/share/lxqt";
in
{
  system.stateVersion = "27.05";
  networking.hostName = "browser";
  time.timeZone = "UTC"; # the page sets the clock to local time

  # The disk has only the packages and can't change. Everything else is in memory.
  boot.loader.grub.enable = false;
  boot.kernelPackages = pkgs.linuxPackagesFor (import ./kernel.nix { inherit pkgs; });
  boot.initrd.includeDefaultModules = false;
  boot.initrd.availableKernelModules = lib.mkForce [ ];
  boot.initrd.kernelModules = lib.mkForce [ ];
  boot.kernelModules = lib.mkForce [ ];
  boot.kernelParams = [ "console=ttyS0" "mitigations=off" "random.trust_cpu=on" "nokaslr" ];
  fileSystems."/" = { device = "none"; fsType = "tmpfs"; options = [ "mode=0755" ]; };
  fileSystems."/nix/store" = { device = "/dev/vda"; fsType = "erofs"; options = [ "ro" ]; neededForBoot = true; };

  users.users.me = { isNormalUser = true; extraGroups = [ "wheel" "video" "audio" "input" ]; initialHashedPassword = ""; };
  security.sudo.wheelNeedsPassword = false;
  services.greetd = {
    enable = true;
    settings.initial_session = { user = "me"; command = "${session}"; };
    settings.default_session = { user = "me"; command = "${session}"; };
  };
  # The page sets the clock through the serial port, and the build prepares the machine
  # there. Whoever has the page has the whole PC anyway.
  systemd.services."serial-getty@ttyS0" = {
    overrideStrategy = "asDropin";
    serviceConfig = {
      ExecStart = [ "" "${pkgs.runtimeShell} -c 'stty raw -echo; echo SERIAL READY; exec ${pkgs.runtimeShell} -l /dev/stdin'" ];
      StandardInput = "tty";
      StandardOutput = "tty";
      StandardError = "tty";
      Type = lib.mkForce "simple";
    };
  };

  services.xserver.desktopManager.lxqt.enable = true;
  programs.labwc.enable = true;
  xdg.portal.enable = lib.mkForce false;
  environment.systemPackages = with pkgs; [ swaybg featherpad htop fastfetch alsa-utils ];
  environment.lxqt.excludePackages = with pkgs; [ xscreensaver lxqt.obconf-qt ];
  fonts.packages = [ pkgs.noto-fonts pkgs.dejavu_fonts ];
  fonts.enableDefaultPackages = false;
  fonts.fontconfig.defaultFonts = { sansSerif = [ "Noto Sans" ]; monospace = [ "DejaVu Sans Mono" ]; };
  environment.etc = {
    "xdg/labwc/rc.xml".source = pkgs.runCommand "rc.xml" { } ''
      # Shadows are drawn again with every move of a window.
      sed -e 's|<dropShadows>yes|<dropShadows>no|' ${defaults}/wayland/labwc/rc.xml > $out
      grep -q '<dropShadows>no' $out
    '';
    "xdg/labwc/menu.xml".source = "${defaults}/wayland/labwc/menu.xml";
    "xdg/labwc/themerc-override".source = "${defaults}/wayland/labwc/themerc-override";
    "xdg/labwc/environment".text = "XKB_DEFAULT_LAYOUT=us\nXCURSOR_THEME=breeze_cursors\nXCURSOR_SIZE=24\n";
    "xdg/labwc/autostart".text = "swaybg -m fill -i ${defaults}/wallpapers/origami-dark-labwc.png &\n";
  }
  # These would wait in the background for a battery, a screen saver or X11 shortcuts.
  // lib.genAttrs (map (n: "xdg/autostart/lxqt-${n}.desktop") [ "powermanagement" "xscreensaver-autostart" "globalkeyshortcuts" "clip-autostart" "policykit-agent" "runner" ])
    (_: { text = "[Desktop Entry]\nType=Application\nName=Off\nExec=true\nHidden=true\n"; });

  # Everything is mixed at once in larger steps, which is less work.
  services.pipewire = {
    enable = true;
    alsa.enable = true;
    pulse.enable = true;
    extraConfig.pipewire."10-steps"."context.properties" = { "default.clock.quantum" = 2048; "default.clock.min-quantum" = 2048; "default.clock.max-quantum" = 4096; };
  };

  # Nothing here has a use for these, and each would take time from the desktop.
  documentation.enable = false;
  nix.enable = false;
  networking = { firewall.enable = false; useDHCP = false; dhcpcd.enable = false; };
  services = { timesyncd.enable = false; udisks2.enable = lib.mkForce false; gvfs.enable = false; logrotate.enable = false; speechd.enable = false; nscd.enable = false; };
  system.nssModules = lib.mkForce [ ];
  programs.command-not-found.enable = false;
  systemd.oomd.enable = false;
  systemd.coredump.enable = false;
  services.journald.settings.Journal = { Storage = "volatile"; RuntimeMaxUse = "8M"; };
  hardware.graphics.enable = lib.mkForce false;
  powerManagement.enable = false;
}
