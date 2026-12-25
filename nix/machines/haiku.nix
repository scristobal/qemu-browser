# Haiku, the open source successor of BeOS, from its official image.
{ pkgs }:
{
  name = "Haiku";
  about = "R1/beta6, the free successor of BeOS";
  disk = pkgs.fetchurl {
    urls = map (m: "${m}/r1beta6/haiku-r1beta6-x86_64-anyboot.iso") [
      "https://mirrors.tnonline.net/haiku/haiku-release"
      "https://mirrors.rit.edu/haiku"
      "https://ftp.osuosl.org/pub/haiku"
    ];
    hash = "sha256-u3dDR0/Rda6lEb4XmXZLoFRGUoW731TEciymHR+09ck=";
  };
  args = [ "-vga" "std" "-usb" "-device" "usb-tablet" "-device" "ide-cd,drive=disk,bus=ide.1" ];
  boot = [ "-boot" "d" ];
  hold = 300; # its menus miss shorter clicks
  steps = [
    { pixel = [ 440 600 "d8d8d8" ]; }                  # "Welcome to Haiku!"
    { click = [ 904 582 ]; }                           # Try Haiku
    { pixel = [ 440 600 "336698" ]; }
    { still = [ 6 0 0 1140 800 ]; }                    # everything but the panel, which shows the load
    # Python takes most of the memory for a moment, because Haiku only clears pages
    # that are free. Cleared pages aren't saved, so there is less to download.
    { click = [ 1212 13 ]; } { wait = 2; } { click = [ 1040 227 ]; } { wait = 3; } # Applications
    { type = "terminal\n"; }
    { pixel = [ 300 400 "ffffff" ]; } { wait = 3; }
    { type = "python3 -c \"b=bytearray(700<<20)\"; exit\n"; }
    { pixel = [ 300 400 "336698" ]; }
    { keys = [ "alt" "w" ]; }
    { wait = 15; }
  ];
}
