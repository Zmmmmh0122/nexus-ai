!include "FileFunc.nsh"

; Refuse malformed /D= arguments (quotes are not supported by NSIS), dot
; segments and non-application directories before touching a previous install.
!macro nexusCheckPath
  ${GetFileName} "$INSTDIR" $R4
  System::Call 'kernel32::GetFullPathNameW(w "$INSTDIR", i ${NSIS_MAX_STRLEN}, w .R3, p 0)i.R5'
  ${If} $R5 == 0
  ${OrIf} $R3 != $INSTDIR
  ${OrIf} $R4 != "${APP_FILENAME}"
    MessageBox MB_OK|MB_ICONSTOP "Please choose a dedicated ${APP_FILENAME} folder." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $R4 0
  ${Do}
    StrCpy $R3 "$INSTDIR" 1 $R4
    ${If} $R3 == ""
      ${ExitDo}
    ${EndIf}
    StrCpy $R3 "$INSTDIR" 2 $R4
    ${If} $R3 == "\."
      MessageBox MB_OK|MB_ICONSTOP "Please choose a path without dot-prefixed folders." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
    IntOp $R4 $R4 + 1
  ${Loop}
!macroend

!macro customInit
  ${If} $INSTDIR != ""
    !insertmacro nexusCheckPath
  ${EndIf}
!macroend

!macro customCheckAppRunning
  !insertmacro nexusCheckPath
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R3
  ${nsProcess::Unload}
  ${If} $R3 == 0
    MessageBox MB_OK|MB_ICONSTOP "Close Nexus AI before installing or uninstalling." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro customUnInstallCheck
  ${If} $R0 != 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  !insertmacro nexusCheckPath
  ${If} $appExe != "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro customUnInstallCheck
!macroend

!macro customRemoveFiles
  !insertmacro nexusCheckPath
  SetOutPath "$TEMP"
  ; electron-builder adds this helper after the afterPack hook.
  Delete "$INSTDIR\resources\elevate.exe"
  !include "${PROJECT_DIR}\..\..\out\uninstall-files.nsh"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  RMDir "$INSTDIR"
!macroend
