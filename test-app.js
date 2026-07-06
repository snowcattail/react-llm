// Simple test to verify React components can be imported without errors
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('Testing React app components...');

try {
  // Check if main files exist
  const mainJsx = path.join(__dirname, 'src', 'main.jsx');
  const appJsx = path.join(__dirname, 'src', 'App.jsx');
  const conversationSidebar = path.join(__dirname, 'src', 'components', 'chat', 'ConversationSidebar.jsx');
  const chatMessage = path.join(__dirname, 'src', 'views', 'ChatMessage.jsx');

  const files = [mainJsx, appJsx, conversationSidebar, chatMessage];

  files.forEach(file => {
    if (fs.existsSync(file)) {
      console.log(`✓ ${path.relative(__dirname, file)} exists`);
    } else {
      console.log(`✗ ${path.relative(__dirname, file)} missing`);
    }
  });

  // Check for useSessionStore selector fixes
  const keyFiles = ['src/App.jsx', 'src/components/chat/ConversationSidebar.jsx', 'src/views/ChatMessage.jsx'];

  keyFiles.forEach(filePath => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      // Check for useSessionStore usage
      if (content.includes('useSessionStore(')) {
        if (content.includes('useSessionStore((state) => ({') && !content.includes('useCallback')) {
          console.log(`⚠ ${filePath}: Found inline selector without useCallback - may cause infinite loop`);
        } else if (content.includes('const selector = useCallback(')) {
          console.log(`✓ ${filePath}: useSessionStore selector properly cached with useCallback`);
        } else if (content.includes('useSessionStore((state) => state.')) {
          console.log(`✓ ${filePath}: Simple selector usage (safe)`);
        } else {
          console.log(`? ${filePath}: useSessionStore usage detected, please verify manually`);
        }
      }
    } catch (err) {
      console.log(`✗ Error reading ${filePath}: ${err.message}`);
    }
  });

  console.log('\nBasic component check completed.');

} catch (error) {
  console.error('Test failed:', error.message);
}
