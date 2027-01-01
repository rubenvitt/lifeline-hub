; Namenswechsel „Lifeline Hub“ → „Lageline“ (LLH-2804).
;
; Die Vorlage von Tauri leitet Ordner, Verknüpfungen und Uninstall-Eintrag vom Produktnamen ab.
; Ohne diese Hooks stünde Lageline nach einem Update neben der alten Installation, und im
; Update-Modus (/UPDATE) legt die Vorlage auch keine Verknüpfungen an.
;
; Den alten Deinstaller rufen die Hooks nicht auf: er löst angeheftete Symbole aus der Taskleiste.
; Die Daten liegen unter der Bundle-ID in %APPDATA% und %LOCALAPPDATA%; hier fasst sie nichts an.
;
; Nur Makros, keine Funktionen: Die Vorlage definiert MANUKEY, MAINBINARYNAME usw. erst nach
; dieser Datei.

!define ALTER_NAME "Lifeline Hub"
!define ALTER_EINTRAG "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ALTER_NAME}"

Var AlterOrdner
Var AltesProgramm
Var AlterDeinstaller
Var AltesEntfernt
Var AlteSuche
Var AlteVerknuepfung
Var Versuche

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $AlterOrdner SHCTX "${MANUKEY}\${ALTER_NAME}" ""
  StrCpy $AltesProgramm "$AlterOrdner\${MAINBINARYNAME}.exe"

  ; Die Vorlage beendet nur ein Programm im neuen Ordner. Vor dem ersten Kopieren: Wer den
  ; Dialog abbricht, behält die alte Installation.
  ${If} $AlterOrdner != ""
  ${AndIf} $AlterOrdner != $INSTDIR
  ${AndIf} ${FileExists} "$AltesProgramm"
    !insertmacro CheckIfAppIsRunning "$AltesProgramm" "${ALTER_NAME}"
  ${EndIf}
!macroend

; NSIS überspringt eine Datei, die sich nicht anlegen lässt (still immer, sonst auf „Ignorieren“),
; und ein Virenschutz kann sie gleich wieder entfernen. Ohne das neue Programm bleibt deshalb
; alles Alte stehen.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $AlterOrdner != ""
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro VerknuepfungenUmziehen "$SMPROGRAMS"
    !insertmacro VerknuepfungenUmziehen "$DESKTOP"
    !insertmacro VerknuepfungenUmziehen "$SMSTARTUP"
    !insertmacro VerknuepfungenUmziehen "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"

    ; Der alte Deinstaller lässt den Schlüssel mit dem Ordner stehen. Ohne seinen Eintrag unter
    ; „Installierte Apps“ ist Lifeline Hub schon deinstalliert, und was im Ordner liegt, gehört
    ; womöglich einem anderen Programm.
    StrCpy $AltesEntfernt 1
    ReadRegStr $AlterDeinstaller SHCTX "${ALTER_EINTRAG}" "UninstallString"
    ${If} $AlterDeinstaller != ""
      !insertmacro AltesProgrammEntfernen
    ${EndIf}

    ; Ließ sich das alte Programm nicht löschen, bleibt sein Eintrag unter „Installierte Apps“,
    ; damit es sich von Hand entfernen lässt.
    ${If} $AltesEntfernt = 1
      DeleteRegKey SHCTX "${ALTER_EINTRAG}"
      DeleteRegKey SHCTX "${MANUKEY}\${ALTER_NAME}"
    ${EndIf}
  ${EndIf}
!macroend

; Legt das alte Programm erst beiseite. Fehlt danach das neue, sind beide dieselbe Datei: der
; gewählte Ordner ist der alte, womöglich anders geschrieben (Netzpfad, Kurzname, Junction). Ein
; Vergleich der Pfade sähe das nicht.
!macro AltesProgrammEntfernen
  ; Ein eben beendetes Programm gibt seine Datei mit Verzug frei.
  StrCpy $Versuche 0
  ${Do}
    Rename "$AltesProgramm" "$AltesProgramm.alt"
    ${IfNotThen} ${FileExists} "$AltesProgramm" ${|} ${ExitDo} ${|}
    ${IfThen} $Versuche >= 20 ${|} ${ExitDo} ${|}
    IntOp $Versuche $Versuche + 1
    Sleep 250
  ${Loop}

  ${IfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Rename "$AltesProgramm.alt" "$AltesProgramm"
  ${Else}
    StrCpy $Versuche 0
    ${Do}
      Delete "$AltesProgramm.alt"
      ${IfNotThen} ${FileExists} "$AltesProgramm.alt" ${|} ${ExitDo} ${|}
      ${IfThen} $Versuche >= 20 ${|} ${ExitDo} ${|}
      IntOp $Versuche $Versuche + 1
      Sleep 250
    ${Loop}
    ${If} ${FileExists} "$AltesProgramm.alt"
      Rename "$AltesProgramm.alt" "$AltesProgramm"
    ${EndIf}

    ${If} ${FileExists} "$AltesProgramm"
      StrCpy $AltesEntfernt 0
    ${Else}
      Delete "$AlterOrdner\uninstall.exe"
      ; Ohne /r: was sonst noch im Ordner liegt, gehört nicht der App.
      RMDir "$AlterOrdner"
    ${EndIf}
  ${EndIf}
!macroend

; Stellt jede Verknüpfung in `ordner`, die auf das alte Programm zeigt, auf Lageline um. Die vom
; alten Installer angelegte heißt danach „Lageline“, eine selbst benannte behält ihren Namen. In
; der Taskleiste behält auch die vom System angelegte ihren Namen: Windows merkt sich die Datei.
!macro VerknuepfungenUmziehen ordner
  FindFirst $AlteSuche $AlteVerknuepfung "${ordner}\*.lnk"
  ${DoWhile} $AlteVerknuepfung != ""
    !insertmacro IsShortcutTarget "${ordner}\$AlteVerknuepfung" "$AltesProgramm"
    Pop $0
    ${If} $0 = 1
      !insertmacro VerknuepfungUmstellen "${ordner}\$AlteVerknuepfung"
      !if "${ordner}" != "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
        ${If} $AlteVerknuepfung == "${ALTER_NAME}.lnk"
          Delete "${ordner}\${PRODUCTNAME}.lnk"
          Rename "${ordner}\$AlteVerknuepfung" "${ordner}\${PRODUCTNAME}.lnk"
        ${EndIf}
      !endif
    ${EndIf}
    FindNext $AlteSuche $AlteVerknuepfung
  ${Loop}
  FindClose $AlteSuche
!macroend

; Ändert die Datei, statt sie neu anzulegen: Argumente, Tastenkürzel, Fenstermodus, Beschreibung
; und ein eigenes Symbol bleiben. Programm, Arbeitsordner und Symbol wechseln, soweit sie in der
; alten Installation lagen. Überschreibt $0 bis $3.
!macro VerknuepfungUmstellen verknuepfung
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("${verknuepfung}", ${STGM_READWRITE})'
      ${IShellLink::SetPath} $0 '(w "$INSTDIR\${MAINBINARYNAME}.exe")'
      ${IShellLink::GetWorkingDirectory} $0 '(.r2, ${MAX_PATH})'
      ${If} $2 == $AlterOrdner
        ${IShellLink::SetWorkingDirectory} $0 '(w "$INSTDIR")'
      ${EndIf}
      ${IShellLink::GetIconLocation} $0 '(.r2, ${MAX_PATH}, .r3)'
      ${If} $2 == $AltesProgramm
        ${IShellLink::SetIconLocation} $0 '(w "$INSTDIR\${MAINBINARYNAME}.exe", r3)'
      ${EndIf}
      ${IPersistFile::Save} $1 '("${verknuepfung}",1)'
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
!macroend
