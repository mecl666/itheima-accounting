/**
 * 黑马记账 —— 应用元信息（单一事实来源）
 *
 * 为什么单独一个文件：
 * 应用名、版本号在多个地方要用（窗口标题、数据目录、左下角版本显示），
 * 集中在这里就不会出现"界面上写着 A、文件却在 B"的问题。
 */

const APP_NAME = '黑马记账';
const APP_ID = 'heima-accounting'; // 用于数据目录的英文标识，避免中文路径带来的极端兼容问题
const APP_VERSION = '0.1.0';

module.exports = { APP_NAME, APP_ID, APP_VERSION };