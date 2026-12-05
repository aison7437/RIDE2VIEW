import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable,
  RefreshControl, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View
} from 'react-native';
import { api, apiConfigured } from './src/api';

const C = {
  bg: '#081321', panel: '#112238', panel2: '#172D45', line: '#29415A',
  text: '#F4F7FA', muted: '#9CB0C4', teal: '#19B7A2', danger: '#E36D70',
  amber: '#E6B45D', white: '#FFFFFF'
};
const label = value => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

function Button({ title, onPress, secondary = false, disabled = false, danger = false }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.buttonSecondary, danger && styles.buttonDanger, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{title}</Text>
  </Pressable>;
}
function Field(props) {
  return <TextInput {...props} placeholderTextColor={C.muted} style={[styles.input, props.style]} />;
}
function Card({ children }) { return <View style={styles.card}>{children}</View>; }
function Section({ title, right, children }) {
  return <View style={styles.section}>
    <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{title}</Text>{right}</View>
    {children}
  </View>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState('phone');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeSent, setChallengeSent] = useState(false);
  const [dashboard, setDashboard] = useState(null);
  const [trips, setTrips] = useState([]);
  const [online, setOnline] = useState(false);
  const [pickupCode, setPickupCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadWorkspace = useCallback(async () => {
    const [d, r] = await Promise.all([
      api('/api/mobility/dashboard'),
      api('/api/ride2go/trips')
    ]);
    setDashboard(d);
    setTrips(Array.isArray(r?.trips) ? r.trips : []);
    setOnline(Boolean(d?.profile?.online));
  }, []);

  const restoreSession = useCallback(async () => {
    if (!apiConfigured()) return;
    try {
      const me = await api('/api/auth/me');
      if (me?.role !== 'driver') {
        await api('/api/auth/logout', { method: 'POST', body: {} });
        return;
      }
      setUser(me);
      await loadWorkspace();
    } catch {
      // A missing/expired session is the normal signed-out state.
    }
  }, [loadWorkspace]);

  useEffect(() => { restoreSession(); }, [restoreSession]);

  const review = useMemo(() => dashboard?.checks?.find(x => x.kind === 'driver'), [dashboard]);
  const approved = Boolean(review?.currentlyEligible);
  const profile = dashboard?.profile;
  const vehicleCategory = profile?.vehicleCategory || profile?.payload?.vehicleCategory || null;
  const offers = trips.filter(t => t.assignment?.status === 'OFFERED');
  const activeTrips = trips.filter(t => ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'].includes(t.status));

  async function beginChallenge() {
    setBusy(true); setError('');
    try {
      const body = authMode === 'phone'
        ? { phone: phone.trim(), name: name.trim() || undefined, role: 'driver' }
        : { email: email.trim(), name: name.trim() || undefined, password: password || undefined, role: 'driver' };
      const result = await api(authMode === 'phone' ? '/api/auth/phone/challenges' : '/api/auth/email/challenges', { method: 'POST', body });
      setChallengeId(result.challengeId);
      setChallengeSent(true);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function verifyChallenge() {
    setBusy(true); setError('');
    try {
      await api('/api/auth/challenges/verify', { method: 'POST', body: { challengeId, code: otp.trim() } });
      const me = await api('/api/auth/me');
      if (me?.role !== 'driver') {
        await api('/api/auth/logout', { method: 'POST', body: {} });
        throw new Error('This account is not authorized for the driver workspace. Contact Ride2View operations.');
      }
      setUser(me);
      setChallengeSent(false);
      setOtp('');
      await loadWorkspace();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function refresh() {
    setRefreshing(true); setError('');
    try { await loadWorkspace(); } catch (e) { setError(e.message); }
    finally { setRefreshing(false); }
  }

  async function changeAvailability(next) {
    setBusy(true); setError('');
    try {
      const result = await api('/api/driver/availability', { method: 'PUT', body: { online: next } });
      setOnline(Boolean(result?.profile?.online));
      await loadWorkspace();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function respond(assignmentId, decision) {
    setBusy(true); setError('');
    try {
      await api('/api/ride2go/assignments/' + encodeURIComponent(assignmentId) + '/respond', { method: 'POST', body: { decision } });
      await loadWorkspace();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function transition(trip, action) {
    setBusy(true); setError('');
    try {
      const body = { version: trip.version };
      if (action === 'start') body.pickupCode = pickupCode.trim();
      await api('/api/ride2go/trips/' + encodeURIComponent(trip.id) + '/' + action, { method: 'POST', body });
      setPickupCode('');
      await loadWorkspace();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function openDirections(destination) {
    if (!destination) return;
    const url = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination);
    try { await Linking.openURL(url); } catch { setError('Could not open a navigation app.'); }
  }

  async function signOut() {
    setBusy(true);
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); }
    catch (e) { setError(e.message); }
    setUser(null); setDashboard(null); setTrips([]); setOnline(false);
    setBusy(false);
  }

  return <View style={styles.root}>
    <StatusBar barStyle="light-content" backgroundColor={C.bg} />
    {!apiConfigured() && <View style={styles.configBanner}><Text style={styles.configText}>Configure EXPO_PUBLIC_API_BASE_URL with the verified HTTPS staging API origin.</Text></View>}
    {!user ? <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.authWrap} keyboardShouldPersistTaps="handled">
        <View style={styles.brandMark}><Text style={styles.brandMarkText}>R2</Text></View>
        <Text style={styles.brand}>RIDE2GO</Text>
        <Text style={styles.subtitle}>DRIVER PARTNER</Text>
        <Text style={styles.hero}>Your workday,{"\n"}under your control.</Text>
        <Card>
          <Text style={styles.sectionTitle}>{challengeSent ? 'Verify your account' : 'Driver sign in'}</Text>
          {!challengeSent ? <>
            <View style={styles.toggleRow}>
              <Pressable onPress={() => setAuthMode('phone')} style={[styles.toggle, authMode === 'phone' && styles.toggleActive]}><Text style={styles.toggleText}>Phone OTP</Text></Pressable>
              <Pressable onPress={() => setAuthMode('email')} style={[styles.toggle, authMode === 'email' && styles.toggleActive]}><Text style={styles.toggleText}>Email OTP</Text></Pressable>
            </View>
            {authMode === 'phone' ? <Field value={phone} onChangeText={setPhone} placeholder="+254 7XX XXX XXX" keyboardType="phone-pad" /> : <>
              <Field value={email} onChangeText={setEmail} placeholder="Email address" autoCapitalize="none" keyboardType="email-address" />
              <Field value={name} onChangeText={setName} placeholder="Full name (new accounts only)" />
              <Field value={password} onChangeText={setPassword} placeholder="Password (new email accounts only)" secureTextEntry />
            </>}
            <Button title={busy ? 'PLEASE WAIT…' : 'SEND VERIFICATION CODE'} onPress={beginChallenge} disabled={busy || !apiConfigured() || (authMode === 'phone' ? !phone.trim() : !email.trim())} />
            <Text style={styles.hint}>The server controls account role and approval. New driver accounts remain offline until operations verifies the required documents.</Text>
          </> : <>
            <Text style={styles.body}>Enter the six-digit code sent to your {authMode === 'phone' ? 'phone' : 'email'}.</Text>
            <Field value={otp} onChangeText={setOtp} placeholder="000000" keyboardType="number-pad" maxLength={6} />
            <Button title={busy ? 'VERIFYING…' : 'VERIFY AND CONTINUE'} onPress={verifyChallenge} disabled={busy || otp.trim().length !== 6} />
            <Button title="USE A DIFFERENT CONTACT" secondary onPress={() => { setChallengeSent(false); setOtp(''); setChallengeId(''); }} />
          </>}
        </Card>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Text style={styles.footer}>Ride2View · Secure driver workspace</Text>
      </ScrollView>
    </KeyboardAvoidingView> : <ScrollView style={styles.flex} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.teal} />}>
      <View style={styles.topBar}>
        <View><Text style={styles.brandSmall}>RIDE2GO</Text><Text style={styles.subtitle}>DRIVER WORKSPACE</Text></View>
        <Pressable onPress={signOut}><Text style={styles.signOut}>SIGN OUT</Text></Pressable>
      </View>
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.flex}><Text style={styles.muted}>WELCOME BACK</Text><Text style={styles.driverName}>{user.name || 'Driver'}</Text><Text style={styles.body}>{user.phone || user.email || ''}</Text></View>
          <View style={[styles.statusDot, { backgroundColor: approved ? C.teal : C.amber }]} />
        </View>
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <View style={styles.flex}><Text style={styles.sectionTitle}>Driver availability</Text><Text style={styles.body}>{approved ? (online ? 'You are online and eligible for offers.' : 'You are offline.') : 'Verification required before going online.'}</Text></View>
          <Switch value={online} onValueChange={changeAvailability} disabled={!approved || busy} trackColor={{ false: C.line, true: C.teal }} thumbColor={C.white} />
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.meta}>VEHICLE: {vehicleCategory ? label(vehicleCategory) : 'NOT SET'}</Text>
          <Text style={styles.meta}>REVIEW: {review ? label(review.status) : 'NOT SUBMITTED'}</Text>
        </View>
      </Card>

      {!!error && <Text style={styles.error}>{error}</Text>}

      {!approved && <Card>
        <Text style={styles.sectionTitle}>Complete driver verification</Text>
        <Text style={styles.body}>Your account is not currently approved for dispatch. Complete your driver profile and submit identity, licence, permit, registration, insurance and inspection evidence for operations review.</Text>
        <Text style={styles.hint}>This app currently displays review status. Secure document capture and upload are not yet enabled in this Android build.</Text>
      </Card>}

      <Section title={'Incoming offers · ' + offers.length}>
        {offers.length === 0 ? <Text style={styles.empty}>No active offers. Offers appear here when operations dispatches an eligible paid trip.</Text> : offers.map(trip => <Card key={trip.id}>
          <View style={styles.rowBetween}><Text style={styles.offerTag}>NEW RIDE OFFER</Text><Text style={styles.meta}>{trip.assignment?.lease_expires_at ? 'EXPIRES ' + new Date(trip.assignment.lease_expires_at).toLocaleTimeString() : 'TIME LIMITED'}</Text></View>
          <Text style={styles.route}>{trip.plan?.pickup || 'Pickup pending'}</Text>
          <Text style={styles.muted}>TO</Text>
          <Text style={styles.route}>{trip.plan?.destination || 'Destination pending'}</Text>
          <Text style={styles.body}>{trip.plan?.passengers || 1} passenger(s) · {label(trip.plan?.tier)}</Text>
          <Text style={styles.hint}>Acceptance remains locked until the server returns the immutable gross fare, platform fee and driver share for this offer. No undisclosed commercial offer can be accepted.</Text>
          <View style={styles.actionRow}>
            <View style={styles.flex}><Button title="ACCEPT" onPress={() => respond(trip.assignment.id, 'ACCEPTED')} disabled={busy || !approved || !Number.isSafeInteger(trip.driverOffer?.grossFareKES) || !Number.isSafeInteger(trip.driverOffer?.platformFeeKES) || !Number.isSafeInteger(trip.driverOffer?.driverShareKES)} /></View>
            <View style={styles.flex}><Button title="DECLINE" secondary onPress={() => respond(trip.assignment.id, 'REJECTED')} disabled={busy} /></View>
          </View>
        </Card>)}
      </Section>

      <Section title={'Active trips · ' + activeTrips.length}>
        {activeTrips.length === 0 ? <Text style={styles.empty}>No active trips assigned.</Text> : activeTrips.map(trip => <Card key={trip.id}>
          <View style={styles.rowBetween}><Text style={styles.offerTag}>TRIP {trip.id.slice(0, 8).toUpperCase()}</Text><Text style={styles.meta}>{label(trip.status)}</Text></View>
          <Text style={styles.route}>{trip.plan?.pickup}</Text>
          <Text style={styles.muted}>TO</Text>
          <Text style={styles.route}>{trip.plan?.destination}</Text>
          <Button title="NAVIGATE TO PICKUP" secondary onPress={() => openDirections(trip.plan?.pickup)} />
          {trip.status === 'ASSIGNED' && <Button title="CONFIRM ARRIVAL" onPress={() => transition(trip, 'arrive')} disabled={busy} />}
          {trip.status === 'ARRIVED' && <>
            <Field value={pickupCode} onChangeText={setPickupCode} placeholder="Customer's 6-digit pickup code" keyboardType="number-pad" maxLength={6} />
            <Button title="VERIFY CODE AND START TRIP" onPress={() => transition(trip, 'start')} disabled={busy || pickupCode.trim().length !== 6} />
          </>}
          {trip.status === 'IN_PROGRESS' && <Button title="COMPLETE TRIP" onPress={() => Alert.alert('Complete trip?', 'Confirm that the journey has been completed.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => transition(trip, 'complete') }])} disabled={busy} />}
        </Card>)}
      </Section>

      <Section title="Recent activity">
        {trips.filter(t => ['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(t.status)).slice(0, 5).map(trip => <View key={trip.id} style={styles.historyRow}><View style={styles.flex}><Text style={styles.body}>{trip.plan?.pickup} → {trip.plan?.destination}</Text><Text style={styles.muted}>{new Date(trip.updated_at).toLocaleString()}</Text></View><Text style={styles.meta}>{label(trip.status)}</Text></View>)}
        {trips.filter(t => ['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(t.status)).length === 0 && <Text style={styles.empty}>Completed trips will appear here.</Text>}
      </Section>
      <Text style={styles.footer}>Ride2View · Refresh to sync with the server</Text>
    </ScrollView>}
    {busy && <View pointerEvents="none" style={styles.busyOverlay}><ActivityIndicator color={C.teal} /></View>}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  configBanner: { backgroundColor: '#583C19', padding: 10 },
  configText: { color: '#FFE3A7', fontSize: 12, textAlign: 'center' },
  authWrap: { flexGrow: 1, justifyContent: 'center', padding: 22, paddingTop: 44 },
  brandMark: { width: 54, height: 54, borderRadius: 17, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', marginBottom: 15 },
  brandMarkText: { color: C.bg, fontWeight: '900', fontSize: 20 },
  brand: { color: C.text, fontSize: 27, fontWeight: '900', letterSpacing: 3 },
  brandSmall: { color: C.text, fontSize: 19, fontWeight: '900', letterSpacing: 2 },
  subtitle: { color: C.teal, fontSize: 10, letterSpacing: 2, fontWeight: '800', marginTop: 3 },
  hero: { color: C.text, fontSize: 34, lineHeight: 39, fontWeight: '800', marginTop: 35, marginBottom: 25 },
  card: { backgroundColor: C.panel, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 13 },
  section: { marginTop: 13, marginBottom: 5 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionTitle: { color: C.text, fontSize: 16, fontWeight: '800', marginBottom: 8 },
  toggleRow: { flexDirection: 'row', backgroundColor: C.bg, borderRadius: 12, padding: 4, marginVertical: 12 },
  toggle: { flex: 1, padding: 11, borderRadius: 9, alignItems: 'center' },
  toggleActive: { backgroundColor: C.panel2 },
  toggleText: { color: C.text, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 13, color: C.text, marginVertical: 6, fontSize: 15 },
  button: { backgroundColor: C.teal, paddingVertical: 14, paddingHorizontal: 14, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 9 },
  buttonSecondary: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line },
  buttonDanger: { backgroundColor: C.danger },
  buttonText: { color: C.bg, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  buttonTextSecondary: { color: C.text },
  disabled: { opacity: 0.45 },
  hint: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 11 },
  body: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  error: { color: '#FF9A9D', backgroundColor: '#3A1D2A', padding: 12, borderRadius: 10, marginVertical: 10, fontSize: 12 },
  footer: { color: '#61768B', textAlign: 'center', fontSize: 10, marginTop: 24, marginBottom: 18, letterSpacing: 0.5 },
  content: { padding: 17, paddingTop: 22, paddingBottom: 38 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  signOut: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  driverName: { color: C.text, fontSize: 22, fontWeight: '800', marginTop: 3 },
  muted: { color: C.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1, marginTop: 5 },
  statusDot: { width: 12, height: 12, borderRadius: 6 },
  divider: { height: 1, backgroundColor: C.line, marginVertical: 15 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 13, gap: 8 },
  meta: { color: C.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  offerTag: { color: C.teal, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  route: { color: C.text, fontSize: 16, fontWeight: '700', marginTop: 7, marginBottom: 4 },
  empty: { color: C.muted, fontSize: 12, lineHeight: 18, paddingVertical: 10 },
  actionRow: { flexDirection: 'row', gap: 9 },
  historyRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 11, gap: 12 },
  busyOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#06101C66', alignItems: 'center', justifyContent: 'center' }
});
