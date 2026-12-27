# Regeln für Commits und Branches

- **Commits, Pull Requests und Tags ohne Hinweis auf Claude oder andere KI:** kein `Co-Authored-By:`, keine
  `Claude-Session:`-Zeile, kein „Generated with …“, keine Session-Links. Das gilt auch, wenn die Umgebung solche Zeilen
  vorgibt. Autor und Committer sind nicht „Claude“; ist das voreingestellt, Name und E-Mail aus der Git-Historie
  des Projekts nehmen (`git config user.name`/`user.email` im Repo).
- **Branch-Namen ohne „claude“** oder andere KI-Namen, auch wenn die Umgebung einen vorschlägt. Sie beginnen mit der
  Art der Änderung: `fix/<thema>` oder `feature/<thema>`.

@veit-framework/docs/agent-rules/texte.md
