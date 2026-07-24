const express = require('express');
const cors = require('cors');
const path = require('path');

// Initialize database (runs schema + seed)
require('./db/database');

const chatRoutes = require('./routes/chat');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3200;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/api', chatRoutes);
app.use('/api/admin', adminRoutes);

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const os = require('os');

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ name, address: iface.address });
      }
    }
  }
  return ips;
}

app.listen(PORT, '0.0.0.0', () => {
  const localIPs = getLocalIPs();
  console.log(`\n  ✅  智能客服系统已启动`);
  console.log(`  📡  本机访问: http://localhost:${PORT}`);
  console.log(`  🔧  管理后台: http://localhost:${PORT}/#admin`);
  if (localIPs.length > 0) {
    console.log(`\n  🌐  局域网访问（同一网络下的其他设备）:`);
    localIPs.forEach(ip => {
      console.log(`     ${ip.name}: http://${ip.address}:${PORT}`);
      console.log(`            管理后台: http://${ip.address}:${PORT}/#admin`);
    });
  }
  console.log(`\n  💡  如其他设备无法访问，请检查防火墙是否放行了 ${PORT} 端口\n`);
});
