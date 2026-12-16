// Windows Script Host (JScript). Keep the task alive while WSL is running.
function keepAlive(args) {
  if (args.length !== 2) return 2;
  var distribution = args.Item(0);
  var user = args.Item(1);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(distribution) ||
      !/^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(user)) return 2;

  var command = '"%SystemRoot%\\System32\\wsl.exe" -d ' + distribution +
                ' -u ' + user + ' --exec /bin/sleep infinity';
  try {
    // Run expands %SystemRoot%. Window style 0 hides the child at creation.
    return WScript.CreateObject('WScript.Shell').Run(command, 0, true);
  } catch (error) {
    return 1;
  }
}

WScript.Quit(keepAlive(WScript.Arguments));
