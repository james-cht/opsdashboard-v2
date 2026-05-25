module.exports = {
  apps: [
    {
      name: 'nextops-v2',
      script: 'npx',
      args: 'vite dev --port 3000 --host 0.0.0.0',
      cwd: '/home/user/webapp-v2',
      env: {
        NODE_ENV: 'development',
        PORT: 3000
      },
      watch: false,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 3000
    }
  ]
}
