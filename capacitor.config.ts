const config = {
  appId: 'com.beamcall.app',
  appName: 'BeamCall',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false,
    },
  },
};

export default config;
