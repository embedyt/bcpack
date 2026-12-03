import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRtcConfiguration,
  deriveNetworkQuality,
  IceCandidateBuffer,
  normalizeIceServerUrl,
  sortSignalsForProcessing,
  validateOutgoingCallTarget,
} from './webrtcSignaling';

test('IceCandidateBuffer queues candidates before remoteDescription and drains in order', () => {
  const buffer = new IceCandidateBuffer();
  const c1 = { candidate: 'candidate:1 1 UDP 1 127.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  const c2 = { candidate: 'candidate:2 1 UDP 1 127.0.0.1 5001 typ host', sdpMid: '0', sdpMLineIndex: 0 };

  assert.equal(buffer.enqueueOrAccept(c1), null);
  assert.equal(buffer.enqueueOrAccept(c1), null);
  assert.equal(buffer.enqueueOrAccept(c2), null);
  assert.equal(buffer.pendingCount(), 2);

  buffer.setRemoteDescriptionReady(true);
  const drained = buffer.drain();
  assert.equal(drained.length, 2);
  assert.equal(drained[0].candidate, c1.candidate);
  assert.equal(drained[1].candidate, c2.candidate);
  assert.equal(buffer.pendingCount(), 0);

  const c3 = { candidate: 'candidate:3 1 UDP 1 127.0.0.1 5002 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  assert.deepEqual(buffer.enqueueOrAccept(c3), c3);
});

test('sortSignalsForProcessing orders offer/answer before ice and hangup/decline last', () => {
  const base = {
    callId: 'c1',
    fromUid: 'u1',
    toUid: 'u2',
    fromBeamId: '11111111',
    toBeamId: '22222222',
    callerName: 'Alice',
    callerAvatarId: 'sky',
    callType: 'video' as const,
  };
  const sorted = sortSignalsForProcessing([
    { ...base, id: 's3', signalType: 'hangup', createdAt: 10 },
    { ...base, id: 's2', signalType: 'ice', createdAt: 5 },
    { ...base, id: 's1', signalType: 'offer', createdAt: 20 },
  ]);
  assert.deepEqual(
    sorted.map((s) => s.signalType),
    ['offer', 'ice', 'hangup']
  );
});

test('validateOutgoingCallTarget validates 8-digit BeamID and blocks self-dial', () => {
  assert.equal(validateOutgoingCallTarget('1234', '56894696').valid, false);
  assert.equal(validateOutgoingCallTarget('56894696', '56894696').valid, false);

  const peer = validateOutgoingCallTarget('4182 7390', '56894696');
  assert.equal(peer.valid, true);
  assert.equal(peer.normalizedBeamId, '41827390');
});

test('deriveNetworkQuality reflects ICE state and RTT', () => {
  assert.equal(deriveNetworkQuality({ iceState: 'checking' }), 'reconnecting');
  assert.equal(deriveNetworkQuality({ iceState: 'disconnected' }), 'reconnecting');
  assert.equal(deriveNetworkQuality({ iceState: 'failed' }), 'disconnected');
  assert.equal(deriveNetworkQuality({ iceState: 'connected', rttMs: 45 }), 'excellent');
  assert.equal(deriveNetworkQuality({ iceState: 'connected', rttMs: 350 }), 'good');
});

test('normalizeIceServerUrl adds turn: scheme when omitted and rejects malformed URLs', () => {
  assert.equal(
    normalizeIceServerUrl('free.expressturn.com:3478'),
    'turn:free.expressturn.com:3478'
  );
  assert.equal(
    normalizeIceServerUrl('turns:free.expressturn.com:443?transport=tcp'),
    'turns:free.expressturn.com:443?transport=tcp'
  );
  assert.equal(normalizeIceServerUrl('https://invalid.example.com'), null);
  assert.equal(normalizeIceServerUrl('   '), null);
});

test('buildRtcConfiguration includes STUN servers and normalizes TURN URLs', () => {
  const base = buildRtcConfiguration();
  assert.ok(base.iceServers && base.iceServers.length >= 2);

  const withTurn = buildRtcConfiguration({
    turnUrl: 'free.expressturn.com:3478',
    turnUsername: 'user',
    turnCredential: 'pass',
  });
  assert.equal(withTurn.iceServers?.length, base.iceServers!.length + 1);
  assert.equal(
    withTurn.iceServers?.[base.iceServers!.length].urls,
    'turn:free.expressturn.com:3478'
  );

  const withInvalidTurn = buildRtcConfiguration({
    turnUrl: 'http://not-a-turn-server',
    turnUsername: 'user',
    turnCredential: 'pass',
  });
  assert.equal(withInvalidTurn.iceServers?.length, base.iceServers!.length);
});
