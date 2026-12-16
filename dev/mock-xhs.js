(function () {
  const files = {}, saves = [], notes = [], rewards = [];
  const paramVersion = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('buildVersion')) : 0;
  const buildVersion = Number.isFinite(paramVersion) && paramVersion > 0 ? paramVersion : 9533000;
  window.mock = { files, saves, notes, rewards };
  window.xhs = { launchOptions: { miniToolEnv: { buildVersion, containerVersion: 'mock' } }, miniTool: {
    async setStorage({ key, data }) {
      localStorage.setItem(key, data);
      return { errMsg: 'setStorage:ok' };
    },
    async getStorage({ key }) {
      return { data: localStorage.getItem(key) };
    },
    async writeTempFile({ data }) {
      const filePath = 'mock/' + (Object.keys(files).length + 1) + '.png';
      files[filePath] = data;
      return { filePath, errMsg: 'writeTempFile:ok' };
    },
    async saveImageToPhotosAlbum(args) {
      saves.push(args);
      return { errMsg:'saveImageToPhotosAlbum:ok' };
    },
    async postNote(args) {
      notes.push(args);
      return { errMsg:'postNote:ok' };
    },
    async rewardAuthor() {
      rewards.push({ argCount: arguments.length });
      return { errMsg: 'rewardAuthor:ok' };
    }
  } };
}());
