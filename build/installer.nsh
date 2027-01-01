; Close a running Momo before updating. The stock check asks PowerShell and can
; wrongly stop the install with "Momo is running", so this one never blocks.
!macro customCheckAppRunning
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
  Pop $0
  ${if} $0 == 0
    Sleep 800
  ${endIf}
!macroend
