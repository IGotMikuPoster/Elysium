Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"

Name "Elysium"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Elysium"
SetCompressor /SOLID lzma
AllowSkipFiles off
ManifestDPIAware true
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Elysium"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Elysium Browser Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Elysium contributors"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ElysiumBrowser"
!define BROWSER_KEY "Software\Clients\StartMenuInternet\Elysium"
!define CAPABILITIES_KEY "${BROWSER_KEY}\Capabilities"
!define URL_KEY "Software\Classes\ElysiumURL"
!define BROWSER_COMMAND '"$INSTDIR\Elysium.exe"'
!define URL_COMMAND '"$INSTDIR\Elysium.exe" -- "%1"'
!define MUI_ICON "${WORK}\elysium.ico"
!define MUI_UNICON "${WORK}\elysium.ico"
!define MUI_WELCOMEPAGE_TITLE "Install Elysium ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Close Elysium before you continue. Setup keeps your profile and adds Elysium to your Start menu.$\r$\n$\r$\nYou can choose Elysium for web links in Windows Settings. Setup leaves your default browser alone.$\r$\n$\r$\nThis preview is unsigned. Use test accounts and disposable passwords."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Elysium is installed"
!define MUI_FINISHPAGE_TEXT "Open Elysium from the Start menu when you are ready."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Integrate
Var IsUpdate

!macro Initialize Prefix
Function ${Prefix}.onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "Elysium requires 64-bit Windows." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
  StrCpy $Integrate 1
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/NOINTEGRATION" $R1
  ${IfNot} ${Errors}
    StrCpy $Integrate 0
  ${EndIf}
  ClearErrors
FunctionEnd
!macroend

!insertmacro Initialize ""
!insertmacro Initialize "un."

!macro RequireClosed
  ${If} ${FileExists} "$INSTDIR\Elysium.exe"
    ; A silent update can start while the old browser is still exiting.
    StrCpy $1 0
    ${If} ${Silent}
      StrCpy $1 60
    ${EndIf}
    ${Do}
      ClearErrors
      FileOpen $0 "$INSTDIR\Elysium.exe" a
      ${IfNot} ${Errors}
        FileClose $0
        ${ExitDo}
      ${EndIf}
      ${If} $1 == 0
        MessageBox MB_ICONSTOP|MB_OK "Close Elysium and try again." /SD IDOK
        SetErrorLevel 1
        Abort
      ${EndIf}
      Sleep 250
      IntOp $1 $1 - 1
    ${Loop}
  ${EndIf}
!macroend

Section "Elysium"
  !insertmacro RequireClosed
  StrCpy $IsUpdate 0
  ${If} $Integrate == 1
  ${AndIf} ${FileExists} "$INSTDIR\Elysium.exe"
    ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      StrCpy $IsUpdate 1
    ${EndIf}
    ClearErrors
  ${EndIf}
  !include "${WORK}\install.nsh"
  SetOutPath "$INSTDIR"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} $Integrate == 1
    CreateShortcut "$SMPROGRAMS\Elysium.lnk" "$INSTDIR\Elysium.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Elysium"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Elysium"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\Elysium.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
    SectionGetSize 0 $0
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" $0

    ; Advertise web links in Default apps. Windows keeps the user's choice.
    WriteRegStr HKCU "${BROWSER_KEY}" "" "Elysium"
    WriteRegStr HKCU "${BROWSER_KEY}\DefaultIcon" "" '"$INSTDIR\Elysium.exe",0'
    WriteRegStr HKCU "${BROWSER_KEY}\shell\open\command" "" '${BROWSER_COMMAND}'
    WriteRegStr HKCU "${CAPABILITIES_KEY}" "ApplicationName" "Elysium"
    WriteRegStr HKCU "${CAPABILITIES_KEY}" "ApplicationDescription" "Open web links in Elysium."
    WriteRegStr HKCU "${CAPABILITIES_KEY}" "ApplicationIcon" '"$INSTDIR\Elysium.exe",0'
    WriteRegStr HKCU "${CAPABILITIES_KEY}\Startmenu" "StartMenuInternet" "Elysium"
    WriteRegStr HKCU "${CAPABILITIES_KEY}\URLAssociations" "http" "ElysiumURL"
    WriteRegStr HKCU "${CAPABILITIES_KEY}\URLAssociations" "https" "ElysiumURL"
    WriteRegStr HKCU "${URL_KEY}" "" "Elysium web link"
    WriteRegStr HKCU "${URL_KEY}" "URL Protocol" ""
    WriteRegStr HKCU "${URL_KEY}\Application" "ApplicationName" "Elysium"
    WriteRegStr HKCU "${URL_KEY}\Application" "ApplicationIcon" '"$INSTDIR\Elysium.exe",0'
    WriteRegStr HKCU "${URL_KEY}\DefaultIcon" "" '"$INSTDIR\Elysium.exe",0'
    WriteRegStr HKCU "${URL_KEY}\shell\open\command" "" '${URL_COMMAND}'
    WriteRegStr HKCU "Software\RegisteredApplications" "Elysium" "${CAPABILITIES_KEY}"
  ${EndIf}
  ${If} ${Errors}
    MessageBox MB_ICONSTOP|MB_OK "Windows could not finish installing Elysium." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  ${If} $Integrate == 1
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
SectionEnd

Function .onInstSuccess
  ${If} $Integrate == 1
  ${AndIf} $IsUpdate == 1
  ${AndIf} ${Silent}
    ${GetParameters} $R0
    ${GetOptions} $R0 "/RELAUNCH" $R1
    ${IfNot} ${Errors}
    ${AndIf} $R1 == ""
      Exec '${BROWSER_COMMAND}'
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  !insertmacro RequireClosed
  SetOutPath "$TEMP"
  !include "${WORK}\remove.nsh"
  ${If} $Integrate == 1
    ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      ; A newer install may have taken over either command.
      ReadRegStr $0 HKCU "${BROWSER_KEY}\shell\open\command" ""
      ${If} $0 == '${BROWSER_COMMAND}'
        ReadRegStr $0 HKCU "Software\RegisteredApplications" "Elysium"
        ${If} $0 == "${CAPABILITIES_KEY}"
          DeleteRegValue HKCU "Software\RegisteredApplications" "Elysium"
        ${EndIf}
        DeleteRegKey HKCU "${BROWSER_KEY}"
      ${EndIf}
      ReadRegStr $0 HKCU "${URL_KEY}\shell\open\command" ""
      ${If} $0 == '${URL_COMMAND}'
        DeleteRegKey HKCU "${URL_KEY}"
      ${EndIf}
      Delete "$SMPROGRAMS\Elysium.lnk"
      DeleteRegKey HKCU "${UNINSTALL_KEY}"
      System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    ${EndIf}
  ${EndIf}
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
