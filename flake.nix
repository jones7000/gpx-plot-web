{
  description = "GPX Plot - plot GPX tracks on a map and export them as images";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      nodejsFor = pkgs: pkgs.nodejs_24;

      commonAttrs = pkgs: {
        pname = "gpx-plot";
        version = "0.0.0";
        src = self;
        nodejs = nodejsFor pkgs;
        # Update whenever package-lock.json changes: set to pkgs.lib.fakeHash,
        # run `nix build` and copy the hash from the error message.
        npmDepsHash = "sha256-7axF4XTPJxtj+8u4qQC3lmEX5h6lcy8+kU1xKcUEeks=";
        env.NG_CLI_ANALYTICS = "false";
      };
    in
    {
      packages = forAllSystems (pkgs: rec {
        gpx-plot = pkgs.buildNpmPackage (commonAttrs pkgs // {
          # The static site, ready to be served by any web server
          installPhase = ''
            runHook preInstall
            cp -r dist/gpx-plot/browser $out
            runHook postInstall
          '';
        });
        default = gpx-plot;
      });

      apps = forAllSystems (pkgs: rec {
        gpx-plot = {
          type = "app";
          program = pkgs.lib.getExe (pkgs.writeShellApplication {
            name = "gpx-plot";
            runtimeInputs = [ pkgs.python3 ];
            text = ''
              port="''${1:-4200}"
              echo "Serving GPX Plot on http://localhost:$port"
              exec python3 -m http.server "$port" --bind 127.0.0.1 --directory ${self.packages.${pkgs.stdenv.hostPlatform.system}.gpx-plot}
            '';
          });
          meta.description = "Serve the production build of GPX Plot locally";
        };
        default = gpx-plot;
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell ({
          packages = [ (nodejsFor pkgs) ] ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.chromium;
          NG_CLI_ANALYTICS = "false";
          shellHook = ''
            export PATH="$PWD/node_modules/.bin:$PATH"
          '';
        } // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          CHROME_BIN = pkgs.lib.getExe pkgs.chromium;
        });
      });

      # nixpkgs has no Chromium for Darwin, so the Karma tests only run on Linux
      checks = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          # Chromium's own sandbox is unavailable inside the Nix build sandbox
          chromeNoSandbox = pkgs.writeShellScript "chromium-no-sandbox" ''
            exec ${pkgs.lib.getExe pkgs.chromium} --no-sandbox "$@"
          '';
        in
        {
          build = self.packages.${system}.gpx-plot;
          test = pkgs.buildNpmPackage (commonAttrs pkgs // {
            pname = "gpx-plot-test";
            CHROME_BIN = chromeNoSandbox;
            buildPhase = ''
              runHook preBuild
              export HOME=$TMPDIR
              npx ng test --watch=false --browsers=ChromeHeadless
              runHook postBuild
            '';
            installPhase = "touch $out";
          });
        });
    };
}
