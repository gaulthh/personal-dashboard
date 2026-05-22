use std::process::Command;

/// Создаёт `std::process::Command` для запуска CLI-инструмента, скрывая консольное окно на Windows.
///
/// На Linux/macOS поведение `Command::new` не меняется — там CLI-процессы и так не открывают окон.
///
/// На Windows без этого флага запуск whisper-cli/ffmpeg/claude из Tauri-приложения сопровождается
/// появлением чёрного консольного окна, что путает пользователя.
pub fn build_command<S: AsRef<std::ffi::OsStr>>(program: S) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW = 0x08000000 — не создавать консольное окно для дочернего процесса.
        // https://docs.microsoft.com/en-us/windows/win32/procthread/process-creation-flags
        cmd.creation_flags(0x08000000);
    }
    cmd
}
