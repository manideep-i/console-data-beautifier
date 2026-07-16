import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

// Precision context router that detects exactly where the right-click menu was triggered
async function getTargetText(commandContext: any): Promise<string | undefined> {
    
    // 1. Detect if the right-click originated from the Text Editor area
    // VS Code context menus pass a Uri or resource mapping map only when clicked inside an active file document
    const isEditorContext = commandContext && (
        commandContext instanceof vscode.Uri || 
        typeof commandContext.path === 'string' || 
        typeof commandContext.fsPath === 'string'
    );

    if (isEditorContext) {
        const editor = vscode.window.activeTextEditor;
        if (editor && !editor.selection.isEmpty) {
            return editor.document.getText(editor.selection);
        }
    }

    // 2. If it wasn't an editor click, prioritize the Integrated Terminal selection instantly
    const activeTerminal = vscode.window.activeTerminal;
    if (activeTerminal) {
        const terminalSelection = (activeTerminal as any).selection;
        if (terminalSelection && terminalSelection.trim() !== "") {
            return terminalSelection;
        }

        // Try a direct clipboard capture fallback only if terminal environment matches
        try {
            await vscode.commands.executeCommand('workbench.action.terminal.copySelection');
            const clipboardText = await vscode.env.clipboard.readText();
            if (clipboardText && clipboardText.trim() !== "") {
                return clipboardText;
            }
        } catch (e) {
            // Context empty
        }
    }

    // 3. Global Fallback: If no specific context flags matched, check if an editor highlight is active anyway
    const editor = vscode.window.activeTextEditor;
    if (editor && !editor.selection.isEmpty) {
        return editor.document.getText(editor.selection);
    }

    return undefined;
}

// Generates an incremental unique filename so no previous file is overwritten
function getUniqueFilePath(baseDir: string): string {
    let filename = 'beautified_output.json';
    let fullPath = path.join(baseDir, filename);
    let counter = 1;

    while (fs.existsSync(fullPath)) {
        filename = `beautified_output_${counter}.json`;
        fullPath = path.join(baseDir, filename);
        counter++;
    }
    return fullPath;
}

function parseAndBeautify(rawText: string): string {
    try {
        let cleanText = rawText
            .replace(/'/g, '"')               // Map Python single quotes
            .replace(/True/g, 'true')         // Map Python Booleans
            .replace(/False/g, 'false')
            .replace(/None/g, 'null');        // Map Python Nulls

        const jsonObject = JSON.parse(cleanText);
        return JSON.stringify(jsonObject, null, 4); 
    } catch (error) {
        return rawText; // Fallback if data format parsing fails
    }
}

export function activate(context: vscode.ExtensionContext) {
    console.log('Console Data Beautifier context isolation enabled.');

    // Command 1: Render clean data into a separate native VS Code Side Webview UI panel
    let toRightTerminal = vscode.commands.registerCommand('console-data-beautifier.toRightTerminal', async (contextId) => {
        const text = await getTargetText(contextId);

        if (!text || text.trim() === "") {
            vscode.window.showWarningMessage("Please select or highlight your text/terminal data first!");
            return;
        }

        const formattedOutput = parseAndBeautify(text);

        const panel = vscode.window.createWebviewPanel(
            'beautifiedDataView',
            'Beautified Side Panel',
            vscode.ViewColumn.Beside, 
            { enableScripts: true }
        );

        panel.webview.html = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <style>
                    body {
                        font-family: var(--vscode-editor-font-family, monospace);
                        font-size: var(--vscode-editor-font-size, 13px);
                        background-color: var(--vscode-editor-background, #1e1e1e);
                        color: var(--vscode-editor-foreground, #d4d4d4);
                        padding: 15px;
                    }
                    pre {
                        white-space: pre-wrap;
                        word-wrap: break-word;
                    }
                </style>
            </head>
            <body>
                <pre><code>${formattedOutput.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code></pre>
            </body>
            </html>
        `;
    });

    // Command 2: Create an incremental unique file under current folder and display in explorer
    let toNewFile = vscode.commands.registerCommand('console-data-beautifier.toNewFile', async (contextId) => {
        const text = await getTargetText(contextId);

        if (!text || text.trim() === "") {
            vscode.window.showWarningMessage("Please select or highlight your text/terminal data first!");
            return;
        }

        const formattedOutput = parseAndBeautify(text);

        const workspaceFolders = vscode.workspace.workspaceFolders;
        let targetDir = "";

        if (workspaceFolders && workspaceFolders.length > 0) {
            targetDir = workspaceFolders[0].uri.fsPath;
        } else {
            vscode.window.showErrorMessage("No active folder open in the workspace explorer!");
            return;
        }

        const uniqueFilePath = getUniqueFilePath(targetDir);

        try {
            fs.writeFileSync(uniqueFilePath, formattedOutput, 'utf8');

            const document = await vscode.workspace.openTextDocument(uniqueFilePath);
            await vscode.window.showTextDocument(document, vscode.ViewColumn.One);

            vscode.window.showInformationMessage(`Successfully saved: ${path.basename(uniqueFilePath)}`);
        } catch (error) {
            vscode.window.showErrorMessage("Failed to write the file data to disk storage!");
        }
    });

    context.subscriptions.push(toRightTerminal, toNewFile);
}

export function deactivate() {}
