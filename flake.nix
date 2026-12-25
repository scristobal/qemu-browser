{
  description = "Operating systems in a browser tab, on a 64-bit PC";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      inherit (pkgs) lib;
      qemu = import ./nix/qemu { inherit pkgs; };
      unzstd = import ./nix/qemu/unzstd.nix { inherit pkgs; };
      machines = import ./nix/machines { inherit pkgs nixpkgs; };
      site = pkgs.runCommand "qemu-browser" { machines = builtins.toJSON (map (m: m.page) machines); nativeBuildInputs = [ pkgs.jq ]; } ''
        mkdir -p $out/machines $out/qemu
        cp ${./site}/* $out
        cp ${qemu}/* ${unzstd}/* $out/qemu
        ${lib.concatMapStrings (m: "ln -s ${m} $out/machines/${m.id}\n") machines}
        # The page shows how much each one has to download before it starts.
        for m in $(jq -r '.[].id' <<< $machines); do
          machines=$(jq -c --arg m $m --argjson size $(jq .packed $out/machines/$m/state.json) 'map(if .id == $m then .size = $size else . end)' <<< $machines)
        done
        echo "$machines" > $out/machines.json
      '';
      serve = pkgs.writeShellApplication {
        name = "serve";
        runtimeInputs = [ pkgs.python3 ];
        text = ''exec python3 ${./nix/serve.py} ${site} "''${1:-8080}"'';
      };
      check = pkgs.writeShellApplication {
        name = "check";
        runtimeInputs = [ pkgs.python3 pkgs.nodejs ];
        text = ''
          pictures=$(realpath -m "''${1:-pictures}"); mkdir -p "$pictures"
          address=$(mktemp); python3 -u ${./nix/serve.py} ${site} 0 > "$address" & trap 'kill %1; rm "$address"' EXIT
          until [ -s "$address" ]; do sleep 0.1; done
          export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
          export LD_LIBRARY_PATH=${lib.makeLibraryPath [ pkgs.libpulseaudio ]} # or Firefox has no sound
          node ${pkgs.runCommand "check" { } "mkdir -p $out/node_modules; cp ${./nix/check/check.mjs} $out/check.mjs; ln -s ${pkgs.playwright-driver} $out/node_modules/playwright-core"}/check.mjs "$(cat "$address")" "$pictures" "''${2:-}"
        '';
      };
      app = program: { type = "app"; program = lib.getExe program; };
    in
    {
      packages.${system} = { inherit qemu site; default = site; } // lib.listToAttrs (map (m: lib.nameValuePair m.id m) machines);
      apps.${system} = { default = app serve; check = app check; };
    };
}
