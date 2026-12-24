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
  // ?capsule=1 simulates the 9.55+ host capsule with documented fields only.
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('capsule')) {
    window.xhs.miniTool.getWindowInfo = async () => ({
      windowWidth: innerWidth, windowHeight: innerHeight, statusBarHeight: 47,
      safeArea: { left: 0, top: 47, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight-47 },
      menuButtons: { back: null, me: null, share: null,
        capsule: { left: innerWidth-99, top: 51, right: innerWidth-12, bottom: 83, width: 87, height: 32 } }
    });
  }
}());
