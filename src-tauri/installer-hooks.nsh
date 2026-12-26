; Microsoft requires read/execute access for the fixed WebView2 renderer on
; Windows 10. Grant access only to the bundled runtime, never to user data.
!include WinVer.nsh
!macro NSIS_HOOK_POSTINSTALL
  ${IfNot} ${AtLeastWin11}
    nsExec::ExecToStack '"$SYSDIR\icacls.exe" "$INSTDIR\WebView2" /grant "*S-1-15-2-2:(OI)(CI)(RX)" "*S-1-15-2-1:(OI)(CI)(RX)"'
    Pop $0
    Pop $1
    ${If} $0 != 0
      Abort "Windows could not grant the WebView2 renderer access to its runtime."
    ${EndIf}
  ${EndIf}
!macroend
