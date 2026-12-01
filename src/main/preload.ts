// Pont entre l'interface et le côté main (seules ces fonctions sont exposées).
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, EditorResult, FrameResult, JobUpdate } from '../shared/types';

const api: Api = {
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  pickCover: () => ipcRenderer.invoke('cover:pick'),
  defaultOutputDir: () => ipcRenderer.invoke('output:default'),
  pathOf: (file) => webUtils.getPathForFile(file),
  run: (req) => ipcRenderer.invoke('convert:run', req),
  cancel: () => ipcRenderer.invoke('convert:cancel'),
  open: (file) => ipcRenderer.invoke('file:open', file),
  trash: (file) => ipcRenderer.invoke('file:trash', file),
  info: (file, thumb) => ipcRenderer.invoke('file:info', file, thumb),
  preview: (file) => ipcRenderer.invoke('epub:preview', file),
  previewData: () => ipcRenderer.invoke('epub:data'),
  openEditor: (req) => ipcRenderer.invoke('editor:open', req),
  editorData: () => ipcRenderer.invoke('editor:data'),
  editorApply: (edit) => ipcRenderer.invoke('editor:apply', edit),
  onEditorResult: (cb) => {
    const handler = (_e: unknown, r: EditorResult) => cb(r);
    ipcRenderer.on('editor:result', handler);
    return () => ipcRenderer.removeListener('editor:result', handler);
  },
  onJobUpdate: (cb) => {
    const handler = (_e: unknown, u: JobUpdate) => cb(u);
    ipcRenderer.on('job:update', handler);
    return () => ipcRenderer.removeListener('job:update', handler);
  },
  youtubeInfo: (url) => ipcRenderer.invoke('youtube:info', url),
  youtubeToolVersion: () => ipcRenderer.invoke('youtube:version'),
  youtubeUpdate: () => ipcRenderer.invoke('youtube:update'),
  openFrame: (req) => ipcRenderer.invoke('frame:open', req),
  frameData: () => ipcRenderer.invoke('frame:data'),
  frameApply: (at) => ipcRenderer.invoke('frame:apply', at),
  onFrameResult: (cb) => {
    const handler = (_e: unknown, r: FrameResult) => cb(r);
    ipcRenderer.on('frame:result', handler);
    return () => ipcRenderer.removeListener('frame:result', handler);
  },
  onDownloadProgress: (cb) => {
    const handler = (_e: unknown, pct: number) => cb(pct);
    ipcRenderer.on('youtube:progress', handler);
    return () => ipcRenderer.removeListener('youtube:progress', handler);
  },
  updateInfo: () => ipcRenderer.invoke('update:info'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
};

contextBridge.exposeInMainWorld('api', api);
