import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Heart, X, ExternalLink, Camera, Upload, Link2, Flame, ShieldCheck,
  AlertTriangle, Gauge, MapPin, Plus, CheckSquare, Square, SlidersHorizontal,
  Sparkles, User, RotateCcw, Copy, Check, Wifi, WifiOff, ArrowLeftRight,
  Trash2, LogOut, Lock, RefreshCw, Clock, Package, Globe, Save, Mail, Ban
} from 'lucide-react';
import {
  collection, doc, onSnapshot, setDoc, deleteDoc
} from 'firebase/firestore';
import {
  onAuthStateChanged, signInWithPopup, signOut
} from 'firebase/auth';
import { db, auth, googleProvider, isFirebaseConfigured } from './firebase';
import { INITIAL_CARS, DEFAULT_CHECKLIST, SWISS_PORTAL_LINKS } from './data/cars';
import { CRITERIA_VERSION, DEFAULT_CRITERIA } from '../lib/criteria';
import BrandLogo from './components/BrandLogo';
import CarIllustration from './components/CarIllustration';

const AMBIENT_THEMES = {
  mblue: { name: 'Bleu M', accent: '#009ADA', glow: 'rgba(0,154,218,0.28)' },
  track: { name: 'Rouge Track', accent: '#E21A2C', glow: 'rgba(226,26,44,0.28)' },
  touring: { name: 'Violet Touring', accent: '#8B5CF6', glow: 'rgba(139,92,246,0.28)' },
  alpina: { name: 'Émeraude ALPINA', accent: '#10B981', glow: 'rgba(16,185,129,0.28)' },
};

const STORAGE_KEYS = {
  role: 'breakmatch_role_v2',
  room: 'breakmatch_room_v2',
  theme: 'breakmatch_theme_v2',
  localVotes: 'breakmatch_local_votes_v2',
  localPhotos: 'breakmatch_local_photos_v2',
  localCars: 'breakmatch_local_custom_cars_v2',
  localChecklist: 'breakmatch_local_checklist_v2',
};

function formatCHF(n) {
  return `CHF ${Number(n || 0).toLocaleString('fr-CH').replace(/\s/g, "'")}`;
}

function formatKm(n) {
  return `${Number(n || 0).toLocaleString('fr-CH').replace(/\s/g, "'")} km`;
}

function formatNumberCH(n) {
  return Number(n || 0).toLocaleString('fr-CH').replace(/\s/g, "'");
}

function formatSyncTime(ts) {
  if (!ts) return 'Jamais';
  try {
    return new Date(ts).toLocaleString('fr-CH', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Récemment';
  }
}

function compressImageFile(file, maxWidth = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture impossible'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image invalide'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function GoogleIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
    </svg>
  );
}

function CarMedia({ car, customPhoto, onOpenPhotoModal }) {
  const [imgFailed, setImgFailed] = useState(false);
  const effectivePhoto = customPhoto || car.image || '';

  useEffect(() => {
    setImgFailed(false);
  }, [effectivePhoto, car.id]);

  const showPhoto = Boolean(effectivePhoto && !imgFailed);

  return (
    <div className="relative w-full h-48 sm:h-60 bg-[#0B0F17] overflow-hidden border-b border-slate-800/80">
      {showPhoto ? (
        <img
          src={effectivePhoto}
          alt={car.model}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <CarIllustration colorHex={car.colorHex} />
      )}

      <div className="absolute inset-x-0 top-0 p-2.5 flex items-center justify-between gap-1.5 bg-gradient-to-b from-black/80 via-black/30 to-transparent">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide bg-black/75 border border-white/15 text-white backdrop-blur-md">
            {car.year} • {car.drivetrain}
          </span>
          {car.trunkLiters && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 border border-sky-400/40 text-sky-200 backdrop-blur-md inline-flex items-center gap-1">
              <Package className="w-3 h-3" /> {car.trunkLiters} L
            </span>
          )}
          {car.reliability >= 90 ? (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 backdrop-blur-md inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" /> {car.reliability}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-400/40 text-amber-300 backdrop-blur-md inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> {car.reliability}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenPhotoModal(car);
          }}
          className="px-2.5 py-1 rounded-xl bg-black/75 hover:bg-black text-[11px] font-semibold text-sky-300 border border-sky-400/40 backdrop-blur-md flex items-center gap-1 shrink-0 transition"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Photo</span>
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-2 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/75 to-transparent">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">{car.brand}</span>
          <h3 className="text-base sm:text-lg font-extrabold text-white leading-snug line-clamp-2 drop-shadow">{car.model}</h3>
        </div>
        <div className="text-right shrink-0">
          <div className="px-2.5 py-1 rounded-xl bg-sky-500/20 border border-sky-400/40 text-white font-black text-sm sm:text-base backdrop-blur-md">
            {formatCHF(car.price)}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  // Google Auth State
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(isFirebaseConfigured && auth));
  const [authError, setAuthError] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);

  // Device profile & room
  const [role, setRole] = useState(() => localStorage.getItem(STORAGE_KEYS.role) || '');
  const [roomCode, setRoomCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || localStorage.getItem(STORAGE_KEYS.room) || 'BREAK-CH-2026').toUpperCase();
  });
  const [draftRole, setDraftRole] = useState('moi');
  const [draftRoom, setDraftRoom] = useState(roomCode);
  const [themeKey, setThemeKey] = useState(() => localStorage.getItem(STORAGE_KEYS.theme) || 'mblue');

  const [tab, setTab] = useState('swipe');
  const [votes, setVotes] = useState({});
  const [photos, setPhotos] = useState({});
  const [customCars, setCustomCars] = useState([]);
  const [syncedListings, setSyncedListings] = useState([]);
  const [syncStatus, setSyncStatus] = useState(null);
  const [criteria, setCriteria] = useState(DEFAULT_CRITERIA);
  const [criteriaDraft, setCriteriaDraft] = useState(DEFAULT_CRITERIA);
  const [showCriteriaEditor, setShowCriteriaEditor] = useState(false);
  const [criteriaSaved, setCriteriaSaved] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditSummary, setAuditSummary] = useState('');
  const [emailPasteText, setEmailPasteText] = useState('');
  const [showEmailPaste, setShowEmailPaste] = useState(false);
  const [isIngestingEmail, setIsIngestingEmail] = useState(false);
  const [emailIngestMsg, setEmailIngestMsg] = useState('');
  const [emailIngestError, setEmailIngestError] = useState('');
  const [checklist, setChecklist] = useState({});
  const [syncOnline, setSyncOnline] = useState(false);

  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [drivetrainFilter, setDrivetrainFilter] = useState('ALL');
  const [minTrunk, setMinTrunk] = useState(470);
  const [maxPrice, setMaxPrice] = useState(35000);
  const [maxKm, setMaxKm] = useState(110000);
  const [onlyReliable, setOnlyReliable] = useState(false);

  // Swipe drag state
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [expandNote, setExpandNote] = useState(false);
  const dragStartRef = useRef(null);

  // Modals
  const [matchModalCar, setMatchModalCar] = useState(null);
  const [photoModalCar, setPhotoModalCar] = useState(null);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [previewFetching, setPreviewFetching] = useState(false);
  const [compareIds, setCompareIds] = useState([]);
  const [copiedCode, setCopiedCode] = useState(false);

  // New car link-first autofill form
  const [autofillLoading, setAutofillLoading] = useState(false);
  const [autofillError, setAutofillError] = useState('');
  const [autofillNote, setAutofillNote] = useState('');
  const [showManualFields, setShowManualFields] = useState(false);
  const [newCar, setNewCar] = useState({
    brand: 'BMW',
    model: '',
    year: 2021,
    price: '',
    km: '',
    power: '',
    trunkLiters: 500,
    engine: 'B48 2.0T Essence',
    drivetrain: '4x4 (xDrive)',
    colorName: 'Noir / Gris',
    colorHex: '#1E293B',
    location: 'Suisse',
    driveTimeFromLausanne: '',
    garage: 'Annonce ajoutée',
    sourcePortal: 'Ajout manuel',
    reliability: 90,
    reliabilityNote: 'Annonce ajoutée manuellement depuis votre veille.',
    highlights: [],
    url: '',
    image: '',
  });

  const theme = AMBIENT_THEMES[themeKey] || AMBIENT_THEMES.mblue;
  const partnerRole = role === 'moi' ? 'partenaire' : 'moi';

  // Listen to Firebase Auth state
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u || null);
      setPermissionDenied(false);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.theme, themeKey);
  }, [themeKey]);

  // Firestore Real-Time Subscriptions (only when authenticated if Firebase is configured)
  useEffect(() => {
    if (!role || !roomCode) return;

    if (!isFirebaseConfigured || !db) {
      setSyncOnline(false);
      try {
        setVotes(JSON.parse(localStorage.getItem(`${STORAGE_KEYS.localVotes}_${roomCode}`) || '{}'));
        setPhotos(JSON.parse(localStorage.getItem(`${STORAGE_KEYS.localPhotos}_${roomCode}`) || '{}'));
        setCustomCars(JSON.parse(localStorage.getItem(`${STORAGE_KEYS.localCars}_${roomCode}`) || '[]'));
        setChecklist(JSON.parse(localStorage.getItem(`${STORAGE_KEYS.localChecklist}_${roomCode}`) || '{}'));
      } catch {
        // ignore parse errors
      }
      return;
    }

    if (!user) return;

    setSyncOnline(true);
    setPermissionDenied(false);

    const handleFsError = (err) => {
      console.error('Firestore error:', err);
      setSyncOnline(false);
      if (err?.code === 'permission-denied') {
        setPermissionDenied(true);
      }
    };

    const unsubVotes = onSnapshot(
      collection(db, 'rooms', roomCode, 'votes'),
      (snap) => {
        setSyncOnline(true);
        setPermissionDenied(false);
        const next = {};
        snap.forEach((d) => {
          const data = d.data();
          if (data?.role && data?.carId && data?.value) {
            next[`${data.role}_${data.carId}`] = data.value;
          }
        });
        setVotes(next);
      },
      handleFsError
    );

    const unsubPhotos = onSnapshot(
      collection(db, 'rooms', roomCode, 'photos'),
      (snap) => {
        const next = {};
        snap.forEach((d) => {
          if (d.data()?.src) next[d.id] = d.data().src;
        });
        setPhotos(next);
      },
      handleFsError
    );

    const unsubCars = onSnapshot(
      collection(db, 'rooms', roomCode, 'customCars'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setCustomCars(list);
      },
      handleFsError
    );

    const unsubListings = onSnapshot(
      collection(db, 'rooms', roomCode, 'listings'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || b.lastSeenAt || 0) - (a.createdAt || a.lastSeenAt || 0));
        setSyncedListings(list);
      },
      handleFsError
    );

    const unsubSyncStatus = onSnapshot(
      doc(db, 'rooms', roomCode, 'meta', 'syncStatus'),
      (snap) => {
        if (snap.exists()) setSyncStatus(snap.data() || null);
      },
      handleFsError
    );

    const unsubCriteria = onSnapshot(
      doc(db, 'rooms', roomCode, 'meta', 'criteria'),
      (snap) => {
        if (snap.exists()) {
          const raw = snap.data() || {};
          const shouldMigrate =
            !raw.userEdited && Number(raw.criteriaVersion || 0) < CRITERIA_VERSION;
          const merged = shouldMigrate
            ? { ...DEFAULT_CRITERIA }
            : { ...DEFAULT_CRITERIA, ...raw };
          setCriteria(merged);
          setCriteriaDraft(merged);
        }
      },
      handleFsError
    );

    const unsubCheck = onSnapshot(
      doc(db, 'rooms', roomCode, 'meta', 'checklist'),
      (snap) => {
        if (snap.exists()) setChecklist(snap.data() || {});
      },
      handleFsError
    );

    return () => {
      unsubVotes();
      unsubPhotos();
      unsubCars();
      unsubListings();
      unsubSyncStatus();
      unsubCriteria();
      unsubCheck();
    };
  }, [role, roomCode, user]);

  const handleGoogleSignIn = async () => {
    if (!auth || !googleProvider) return;
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error(err);
      if (err?.code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domaine non autorisé (${window.location.hostname}). Ajoutez-le dans Firebase > Authentication > Paramètres > Domaines autorisés.`
        );
      } else if (err?.code === 'auth/popup-blocked') {
        setAuthError('Fenêtre bloquée par le navigateur. Autorisez les pop-ups pour ce site et réessayez.');
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(`Erreur de connexion Google (${err?.code || 'inconnue'}).`);
      }
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
    setVotes({});
    setPhotos({});
    setCustomCars([]);
    setSyncedListings([]);
    setSyncStatus(null);
    setChecklist({});
  };

  const handleTriggerSyncNow = async () => {
    if (!user || isSyncingNow) return;
    setIsSyncingNow(true);
    setSyncError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/sync-cars', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ roomCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erreur serveur (${res.status})`);
      }
    } catch (err) {
      setSyncError(err.message || 'Impossible de lancer la synchronisation.');
    } finally {
      setIsSyncingNow(false);
    }
  };

  const handleAuditListings = async () => {
    if (!user || isAuditing) return;
    setIsAuditing(true);
    setSyncError('');
    setAuditSummary('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/audit-listings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ roomCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erreur serveur (${res.status})`);
      }
      setAuditSummary(
        `Vérifié ${data.checked} annonce(s) : ${data.kept} conservée(s), ${data.deletedInvalid} supprimée(s), ${data.markedOutdated} marquée(s) vendue(s).`
      );
    } catch (err) {
      setSyncError(err.message || 'Erreur lors de la vérification des liens.');
    } finally {
      setIsAuditing(false);
    }
  };

  const handleSaveCriteria = async (e) => {
    e.preventDefault();
    const next = {
      ...criteria,
      minTrunkLiters: Math.max(300, Number(criteriaDraft.minTrunkLiters) || 470),
      maxPrice: Math.max(5000, Number(criteriaDraft.maxPrice) || 35000),
      maxKm: Math.max(10000, Number(criteriaDraft.maxKm) || 110000),
      minYear: Math.max(2010, Number(criteriaDraft.minYear) || 2019),
      originCity: String(criteriaDraft.originCity || 'Lausanne').trim() || 'Lausanne',
      qualityNotes: String(criteriaDraft.qualityNotes || DEFAULT_CRITERIA.qualityNotes).trim(),
      userEdited: true,
      updatedAt: Date.now(),
    };
    setCriteria(next);
    if (isFirebaseConfigured && db && user) {
      await setDoc(doc(db, 'rooms', roomCode, 'meta', 'criteria'), next, { merge: true });
    }
    setCriteriaSaved(true);
    setTimeout(() => setCriteriaSaved(false), 2000);
  };

  const handleManualEmailIngest = async (e) => {
    e.preventDefault();
    if (!user || !emailPasteText.trim() || isIngestingEmail) return;
    setIsIngestingEmail(true);
    setEmailIngestError('');
    setEmailIngestMsg('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ingest-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          subject: 'Import manuel depuis BreakMatch',
          text: emailPasteText.trim(),
          roomCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erreur serveur (${res.status})`);
      }
      setEmailIngestMsg(
        `Import terminé : ${data.addedCount || 0} nouvelle(s), ${data.updatedCount || 0} mise(s) à jour, ${data.skippedCount || 0} filtrée(s).`
      );
      setEmailPasteText('');
    } catch (err) {
      setEmailIngestError(err.message || 'Impossible d’importer cet email.');
    } finally {
      setIsIngestingEmail(false);
    }
  };

  const fetchListingPreviewImage = async (targetUrl) => {
    if (!user || !targetUrl?.trim()) return { image: null, error: 'Connexion Google requise.' };
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/listing-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ url: targetUrl.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { image: null, error: data.error || 'Impossible de lire cette annonce.' };
      }
      if (data.image) return { image: data.image, error: null };
      if (data.blocked) {
        return {
          image: null,
          error: 'Ce site bloque l’extraction auto — importe une capture d’écran ou colle l’URL directe de l’image.',
        };
      }
      return {
        image: null,
        error: 'Aucune photo trouvée automatiquement sur cette page.',
      };
    } catch {
      return { image: null, error: 'Erreur réseau lors de la lecture de la page.' };
    }
  };

  const allCars = useMemo(() => {
    if (syncedListings.length > 0) {
      const knownIds = new Set([
        ...customCars.map((c) => c.id),
        ...syncedListings.map((c) => c.id),
      ]);
      // Keep any starter car that already received a vote so historical matches aren't lost
      const votedStarters = INITIAL_CARS.filter(
        (c) => !knownIds.has(c.id) && (votes[`moi_${c.id}`] || votes[`partenaire_${c.id}`])
      );
      return [...customCars, ...syncedListings, ...votedStarters];
    }
    return [...customCars, ...INITIAL_CARS];
  }, [customCars, syncedListings, votes]);

  const availableBrands = useMemo(() => {
    const set = new Set(allCars.filter((c) => c.status !== 'outdated').map((c) => c.brand).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [allCars]);

  const filteredDeck = useMemo(() => {
    return allCars.filter((car) => {
      if (car.status === 'outdated') return false;
      if (votes[`${role}_${car.id}`]) return false;
      if (brandFilter !== 'ALL' && car.brand !== brandFilter) return false;
      if (drivetrainFilter === '4x4' && !/4x4|xdrive|quattro|4matic|4motion|awd/i.test(car.drivetrain || '')) {
        return false;
      }
      if (drivetrainFilter === 'traction' && !/traction|fwd|avant/i.test(car.drivetrain || '')) {
        return false;
      }
      if ((car.trunkLiters || 470) < minTrunk) return false;
      if (car.price > maxPrice) return false;
      if (car.km > maxKm) return false;
      if (onlyReliable && car.reliability < 88) return false;
      return true;
    });
  }, [allCars, votes, role, brandFilter, drivetrainFilter, minTrunk, maxPrice, maxKm, onlyReliable]);

  const myLikes = useMemo(
    () => allCars.filter((c) => votes[`${role}_${c.id}`] === 'like'),
    [allCars, votes, role]
  );

  const matches = useMemo(
    () =>
      allCars.filter(
        (c) => votes[`moi_${c.id}`] === 'like' && votes[`partenaire_${c.id}`] === 'like'
      ),
    [allCars, votes]
  );

  const currentCar = filteredDeck[0] || null;

  useEffect(() => {
    setExpandNote(false);
  }, [currentCar?.id]);

  const handleStartEngine = (e) => {
    e.preventDefault();
    const cleanRoom = (draftRoom || 'BREAK-CH-2026').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    localStorage.setItem(STORAGE_KEYS.role, draftRole);
    localStorage.setItem(STORAGE_KEYS.room, cleanRoom);
    setRoomCode(cleanRoom);
    setRole(draftRole);
  };

  const castVote = async (car, value) => {
    if (!car || !role) return;
    const key = `${role}_${car.id}`;
    const partnerAlreadyLiked = votes[`${partnerRole}_${car.id}`] === 'like';

    const nextVotes = { ...votes, [key]: value };
    setVotes(nextVotes);
    setDragX(0);

    if (value === 'like' && partnerAlreadyLiked) {
      setMatchModalCar(car);
    }

    if (isFirebaseConfigured && db && user) {
      try {
        await setDoc(doc(db, 'rooms', roomCode, 'votes', key), {
          role,
          carId: car.id,
          value,
          email: user.email || '',
          updatedAt: Date.now(),
        });
      } catch (err) {
        if (err?.code === 'permission-denied') setPermissionDenied(true);
      }
    } else {
      localStorage.setItem(`${STORAGE_KEYS.localVotes}_${roomCode}`, JSON.stringify(nextVotes));
    }
  };

  const resetMyVotes = async () => {
    if (!window.confirm('Réinitialiser tous TES votes pour revoir toutes les voitures ?')) return;
    const nextVotes = { ...votes };
    const myKeys = Object.keys(nextVotes).filter((k) => k.startsWith(`${role}_`));
    myKeys.forEach((k) => delete nextVotes[k]);
    setVotes(nextVotes);

    if (isFirebaseConfigured && db && user) {
      await Promise.all(myKeys.map((k) => deleteDoc(doc(db, 'rooms', roomCode, 'votes', k))));
    } else {
      localStorage.setItem(`${STORAGE_KEYS.localVotes}_${roomCode}`, JSON.stringify(nextVotes));
    }
  };

  const saveCarPhoto = async (carId, src) => {
    const nextPhotos = { ...photos, [carId]: src };
    setPhotos(nextPhotos);
    if (isFirebaseConfigured && db && user) {
      await setDoc(doc(db, 'rooms', roomCode, 'photos', carId), {
        src,
        updatedBy: user.email || role,
        updatedAt: Date.now(),
      });
    } else {
      localStorage.setItem(`${STORAGE_KEYS.localPhotos}_${roomCode}`, JSON.stringify(nextPhotos));
    }
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !photoModalCar) return;
    setPhotoSaving(true);
    setPhotoError('');
    try {
      const dataUrl = await compressImageFile(file);
      await saveCarPhoto(photoModalCar.id, dataUrl);
      setPhotoModalCar(null);
    } catch {
      setPhotoError('Impossible de traiter cette image. Essaie une capture d’écran JPG/PNG.');
    } finally {
      setPhotoSaving(false);
    }
  };

  const handlePhotoUrlSubmit = async (e) => {
    e.preventDefault();
    if (!photoUrlInput.trim() || !photoModalCar) return;
    setPhotoSaving(true);
    setPhotoError('');
    try {
      await saveCarPhoto(photoModalCar.id, photoUrlInput.trim());
      setPhotoUrlInput('');
      setPhotoModalCar(null);
    } catch {
      setPhotoError('Erreur lors de l’enregistrement.');
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleAutofillFromUrl = async () => {
    const rawUrl = newCar.url.trim();
    if (!rawUrl || !user || autofillLoading) return;
    setAutofillLoading(true);
    setAutofillError('');
    setAutofillNote('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/listing-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ url: rawUrl, autofill: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erreur serveur (${res.status})`);
      }
      if (data.car) {
        setNewCar((prev) => ({
          ...prev,
          ...data.car,
          url: data.car.url || rawUrl,
        }));
      }
      setShowManualFields(true);
      if (data.likelySold) {
        setAutofillError('Attention : cette annonce semble déjà vendue ou expirée sur le site.');
      } else if (data.blocked) {
        setAutofillNote('Champs pré-remplis via IA — vérifiez le prix et le kilométrage avant d’ajouter.');
      } else {
        setAutofillNote('Fiche remplie automatiquement ✓ Vérifiez puis cliquez sur Ajouter.');
      }
    } catch (err) {
      setAutofillError(err.message || 'Impossible de lire ce lien automatiquement.');
      setShowManualFields(true);
    } finally {
      setAutofillLoading(false);
    }
  };

  const handleAddCustomCar = async (e) => {
    e.preventDefault();
    if (!showManualFields && newCar.url.trim()) {
      await handleAutofillFromUrl();
      return;
    }
    if (!newCar.model.trim()) return;
    const id = `custom-${Date.now()}`;
    const trunkLiters = Number(newCar.trunkLiters) || 500;
    const power = Number(newCar.power) || 0;
    const item = {
      id,
      brand: newCar.brand || 'BMW',
      model: newCar.model.trim(),
      year: Number(newCar.year) || 2021,
      price: Number(newCar.price) || 30000,
      km: Number(newCar.km) || 70000,
      power,
      trunkLiters,
      engine: newCar.engine || 'Essence',
      transmission: 'Automatique',
      drivetrain: newCar.drivetrain || '4x4 (xDrive)',
      colorName: newCar.colorName || 'Non spécifiée',
      colorHex: newCar.colorHex || '#1E293B',
      location: newCar.location || 'Suisse',
      driveTimeFromLausanne: newCar.driveTimeFromLausanne.trim() || 'Suisse',
      garage: newCar.garage || 'Annonce ajoutée',
      sourcePortal: newCar.sourcePortal || 'Ajout manuel',
      reliability: Number(newCar.reliability) || 90,
      reliabilityNote: newCar.reliabilityNote || 'Annonce ajoutée manuellement depuis votre veille.',
      highlights:
        Array.isArray(newCar.highlights) && newCar.highlights.length > 0
          ? newCar.highlights
          : [`Coffre ${trunkLiters} L`, newCar.drivetrain || '4x4', power ? `${power} ch` : 'Essence'],
      url: newCar.url.trim() || 'https://www.autoscout24.ch/fr',
      image: newCar.image.trim() || null,
      status: 'active',
      createdAt: Date.now(),
    };

    const next = [item, ...customCars];
    setCustomCars(next);
    if (isFirebaseConfigured && db && user) {
      await setDoc(doc(db, 'rooms', roomCode, 'customCars', id), item);
    } else {
      localStorage.setItem(`${STORAGE_KEYS.localCars}_${roomCode}`, JSON.stringify(next));
    }

    setNewCar({
      brand: 'BMW',
      model: '',
      year: 2021,
      price: '',
      km: '',
      power: '',
      trunkLiters: 500,
      engine: 'B48 2.0T Essence',
      drivetrain: '4x4 (xDrive)',
      colorName: 'Noir / Gris',
      colorHex: '#1E293B',
      location: 'Suisse',
      driveTimeFromLausanne: '',
      garage: 'Annonce ajoutée',
      sourcePortal: 'Ajout manuel',
      reliability: 90,
      reliabilityNote: 'Annonce ajoutée manuellement depuis votre veille.',
      highlights: [],
      url: '',
      image: '',
    });
    setShowManualFields(false);
    setAutofillError('');
    setAutofillNote('');
    setTab('swipe');
  };

  const toggleChecklist = async (idx) => {
    const next = { ...checklist, [idx]: !checklist[idx] };
    setChecklist(next);
    if (isFirebaseConfigured && db && user) {
      await setDoc(doc(db, 'rooms', roomCode, 'meta', 'checklist'), next);
    } else {
      localStorage.setItem(`${STORAGE_KEYS.localChecklist}_${roomCode}`, JSON.stringify(next));
    }
  };

  const markCarSold = async (car) => {
    if (!car) return;
    if (!window.confirm(`Marquer "${car.brand} ${car.model}" comme vendue / expirée pour vous deux ?`)) {
      return;
    }
    const patch = {
      status: 'outdated',
      outdatedAt: Date.now(),
      outdatedReason: `Signalée vendue par ${role === 'moi' ? 'Moi' : 'Mon copain'}`,
    };
    const isCustom = String(car.id || '').startsWith('custom-');
    if (isCustom) {
      const next = customCars.map((c) => (c.id === car.id ? { ...c, ...patch } : c));
      setCustomCars(next);
      if (isFirebaseConfigured && db && user) {
        await setDoc(doc(db, 'rooms', roomCode, 'customCars', car.id), patch, { merge: true });
      } else {
        localStorage.setItem(`${STORAGE_KEYS.localCars}_${roomCode}`, JSON.stringify(next));
      }
    } else {
      setSyncedListings((prev) => prev.map((c) => (c.id === car.id ? { ...c, ...patch } : c)));
      if (isFirebaseConfigured && db && user) {
        await setDoc(doc(db, 'rooms', roomCode, 'listings', car.id), patch, { merge: true });
      }
    }
    setDragX(0);
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 2 ? [...prev, id] : [prev[1], id]
    );
  };

  const copyShareUrl = () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;
    navigator.clipboard?.writeText(url);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Drag handlers (horizontal intent detection so vertical iOS scrolling isn't hijacked)
  const onPointerDown = (e) => {
    if (e.target.closest('button, a, input, select, textarea')) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, locked: null };
  };
  const onPointerMove = (e) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (start.locked === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (start.locked === 'x') setIsDragging(true);
    }
    if (start.locked === 'x') {
      setDragX(dx);
    }
  };
  const onPointerUp = () => {
    const start = dragStartRef.current;
    if (!start) return;
    if (start.locked === 'x' && dragX > 95 && currentCar) {
      castVote(currentCar, 'like');
    } else if (start.locked === 'x' && dragX < -95 && currentCar) {
      castVote(currentCar, 'nope');
    } else {
      setDragX(0);
    }
    setIsDragging(false);
    dragStartRef.current = null;
  };

  // 1. LOADING AUTH STATE
  if (authLoading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center space-y-4">
        <BrandLogo size={64} />
        <div className="text-xs font-bold uppercase tracking-widest text-sky-400 animate-pulse">
          Initialisation du cockpit…
        </div>
      </div>
    );
  }

  // 2. GOOGLE SIGN-IN SCREEN (when Firebase is configured & user not signed in)
  if (isFirebaseConfigured && auth && !user) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-md rounded-3xl bg-[#11151E]/95 border border-slate-800 shadow-2xl overflow-hidden">
          <div className="h-1.5 m-stripe" />
          <div className="p-6 sm:p-8 text-center space-y-6">
            <div className="flex flex-col items-center">
              <BrandLogo size={76} />
              <h1 className="mt-4 text-2xl font-black tracking-tight text-white">
                BreakMatch <span className="text-sky-400">M</span>
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Accès privé réservé à vos deux comptes Google
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#0B0F17] border border-slate-800 text-xs text-slate-400 flex items-center gap-2.5 text-left">
              <Lock className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                Vos votes, matchs et photos sont synchronisés en temps réel et protégés en mode production.
              </span>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full py-3.5 px-4 rounded-2xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-sm flex items-center justify-center gap-3 shadow-lg active:scale-[0.98] transition"
            >
              <GoogleIcon />
              <span>Se connecter avec Google</span>
            </button>

            {authError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 text-left">
                {authError}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. PILOT SELECTION SCREEN (once per device)
  if (!role) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-md rounded-3xl bg-[#11151E]/95 border border-slate-800 shadow-2xl overflow-hidden">
          <div className="h-1.5 m-stripe" />
          <div className="p-6 sm:p-8">
            <div className="flex flex-col items-center text-center mb-6">
              <BrandLogo size={68} />
              <h1 className="mt-3 text-2xl font-black tracking-tight text-white">
                BreakMatch <span className="text-sky-400">M</span>
              </h1>
              {user && (
                <div className="mt-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
                  Connecté : {user.email}
                </div>
              )}
            </div>

            <form onSubmit={handleStartEngine} className="space-y-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Qui utilise cet appareil ?
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { id: 'moi', label: 'Moi', sub: 'Pilote 1' },
                    { id: 'partenaire', label: 'Mon copain', sub: 'Pilote 2' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraftRole(opt.id)}
                      className={`p-4 rounded-2xl border text-left transition ${
                        draftRole === opt.id
                          ? 'bg-sky-500/15 border-sky-400 text-white shadow-[0_0_20px_rgba(56,189,248,0.2)]'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold text-base">{opt.label}</div>
                      <div className="text-xs opacity-70">{opt.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Code de salon partagé
                </label>
                <input
                  type="text"
                  value={draftRoom}
                  onChange={(e) => setDraftRoom(e.target.value.toUpperCase())}
                  placeholder="BREAK-CH-2026"
                  className="w-full px-4 py-3 rounded-xl bg-[#0B0F17] border border-slate-700 text-base text-white font-mono font-bold tracking-wider focus:outline-none focus:border-sky-400"
                />
              </div>

              <button
                type="submit"
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#009ADA] via-[#1C3F94] to-[#E21A2C] text-white font-black uppercase tracking-widest text-sm shadow-lg active:scale-[0.98] transition"
              >
                Engine Start / Stop • Entrer
              </button>

              {user && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-2 text-xs text-slate-400 hover:text-white"
                >
                  Changer de compte Google
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    );
  }

  const rpmRatio = Math.min(1, Math.abs(dragX) / 110);

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] flex flex-col overflow-x-clip">
      <div className="sticky top-0 z-40 bg-[#080A0F]/90 backdrop-blur-xl pt-[env(safe-area-inset-top)]">
        <div className="h-1 m-stripe" />
        <header className="border-b border-slate-800/80 px-4 py-3">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={36} />
            <div>
              <div className="font-black text-base leading-none tracking-tight text-white">
                BreakMatch <span style={{ color: theme.accent }}>M</span>
              </div>
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                <span className="font-semibold text-slate-300">
                  {role === 'moi' ? 'Moi' : 'Mon copain'}
                </span>
                <span>•</span>
                {syncOnline ? (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <Wifi className="w-3 h-3" /> Sync Live
                  </span>
                ) : (
                  <span className="text-amber-400 flex items-center gap-1">
                    <WifiOff className="w-3 h-3" /> {permissionDenied ? 'Accès refusé' : 'Local'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {tab === 'swipe' && (
              <button
                type="button"
                onClick={() => setShowFilters((s) => !s)}
                className={`p-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                  showFilters
                    ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                    : 'bg-[#11151E] border-slate-800 text-slate-300'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Filtres</span>
              </button>
            )}
            <div className="px-2.5 py-1.5 rounded-xl bg-[#11151E] border border-slate-800 text-xs font-bold text-rose-400 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              <span>{matches.length}</span>
            </div>
          </div>
        </div>
      </header>
      </div>

      <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4">
        {permissionDenied && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <Lock className="w-4 h-4" /> Compte non autorisé par les règles Firestore
            </div>
            <p>
              L’adresse <b>{user?.email}</b> n’est pas dans la liste autorisée de Firestore Rules. Ajoutez-la en minuscules dans <i>Firestore Database → Règles</i> puis publiez.
            </p>
          </div>
        )}

        {/* TAB 1: SWIPE */}
        {tab === 'swipe' && (
          <div className="space-y-4">
            {showFilters && (
              <div className="p-4 rounded-2xl bg-[#11151E] border border-slate-800 space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {availableBrands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBrandFilter(b)}
                      className={`px-2.5 py-1 rounded-lg font-bold border ${
                        brandFilter === b
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                      }`}
                    >
                      {b === 'ALL' ? 'Toutes' : b}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'ALL', label: '4x4 & Traction' },
                    { id: '4x4', label: '4x4 uniquement' },
                    { id: 'traction', label: 'Traction uniquement' },
                  ].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDrivetrainFilter(d.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold border ${
                        drivetrainFilter === d.id
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-slate-400 mb-1">
                      <span>Prix max</span>
                      <span className="text-white font-bold">{formatCHF(maxPrice)}</span>
                    </div>
                    <input
                      type="range"
                      min={18000}
                      max={35000}
                      step={500}
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(Number(e.target.value))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400 mb-1">
                      <span>Km max</span>
                      <span className="text-white font-bold">{formatKm(maxKm)}</span>
                    </div>
                    <input
                      type="range"
                      min={40000}
                      max={110000}
                      step={5000}
                      value={maxKm}
                      onChange={(e) => setMaxKm(Number(e.target.value))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-slate-400 mb-1">
                    <span>Coffre min</span>
                    <span className="text-white font-bold">≥ {minTrunk} L</span>
                  </div>
                  <input
                    type="range"
                    min={400}
                    max={650}
                    step={10}
                    value={minTrunk}
                    onChange={(e) => setMinTrunk(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyReliable}
                    onChange={(e) => setOnlyReliable(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Uniquement fiabilité ≥ 88/100 (moteurs éprouvés)</span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-12 gap-1 px-1">
              {Array.from({ length: 12 }).map((_, i) => {
                const active = rpmRatio > i / 12;
                const color = i < 6 ? '#009ADA' : i < 9 ? '#F59E0B' : '#E21A2C';
                return (
                  <div
                    key={i}
                    className="h-1.5 rounded-full transition-all duration-75"
                    style={{
                      backgroundColor: active ? color : '#1E293B',
                      boxShadow: active ? `0 0 8px ${color}` : 'none',
                    }}
                  />
                );
              })}
            </div>

            {currentCar ? (
              <div
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{
                  transform: `translateX(${dragX}px) rotate(${dragX * 0.035}deg)`,
                  boxShadow: `0 20px 50px -15px ${theme.glow}`,
                }}
                className={`relative rounded-3xl bg-[#11151E] border border-slate-800 overflow-hidden touch-pan-y select-none ios-no-callout ${
                  isDragging ? '' : 'transition-transform duration-150 ease-out'
                }`}
              >
                {dragX > 45 && (
                  <div className="absolute top-16 left-5 z-20 px-4 py-1.5 rounded-xl border-2 border-emerald-400 bg-emerald-500/20 text-emerald-300 font-black text-xl tracking-widest -rotate-12 backdrop-blur-sm">
                    LIKE M
                  </div>
                )}
                {dragX < -45 && (
                  <div className="absolute top-16 right-5 z-20 px-4 py-1.5 rounded-xl border-2 border-rose-500 bg-rose-500/20 text-rose-300 font-black text-xl tracking-widest rotate-12 backdrop-blur-sm">
                    PASS
                  </div>
                )}

                <CarMedia
                  car={currentCar}
                  customPhoto={photos[currentCar.id]}
                  onOpenPhotoModal={(c) => {
                    setPhotoModalCar(c);
                    setPhotoUrlInput('');
                    setPhotoError('');
                  }}
                />

                <div className="p-3 space-y-2.5">
                  <div className="flex gap-2">
                    <a
                      href={currentCar.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="flex-1 min-w-0 py-2 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Voir l’annonce ↗</span>
                    </a>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markCarSold(currentCar);
                      }}
                      title="Signaler cette annonce comme vendue / expirée"
                      className="px-2.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-xs font-bold flex items-center gap-1 shrink-0 transition"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Vendue</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    <div className="py-1.5 px-1 rounded-xl bg-[#0B0F17] border border-slate-800/80">
                      <div className="text-[9px] uppercase text-slate-400">Km</div>
                      <div className="text-[11px] font-extrabold text-white mt-0.5 tabular-nums">{formatNumberCH(currentCar.km)}</div>
                    </div>
                    <div className="py-1.5 px-1 rounded-xl bg-[#0B0F17] border border-slate-800/80">
                      <div className="text-[9px] uppercase text-slate-400">Coffre</div>
                      <div className="text-[11px] font-extrabold text-sky-300 mt-0.5">{currentCar.trunkLiters || 470} L</div>
                    </div>
                    <div className="py-1.5 px-1 rounded-xl bg-[#0B0F17] border border-slate-800/80">
                      <div className="text-[9px] uppercase text-slate-400">Puiss.</div>
                      <div className="text-[11px] font-extrabold text-white mt-0.5">{currentCar.power ? `${currentCar.power} ch` : '—'}</div>
                    </div>
                    <div className="py-1.5 px-1 rounded-xl bg-[#0B0F17] border border-slate-800/80">
                      <div className="text-[9px] uppercase text-slate-400">Moteur</div>
                      <div className="text-[11px] font-extrabold text-white mt-0.5 truncate">{(currentCar.engine || 'Essence').split(' ')[0]}</div>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs text-slate-400">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 min-w-0 truncate">
                        <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">{currentCar.location} • {currentCar.garage}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {filteredDeck.length} rest.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {currentCar.driveTimeFromLausanne && (
                        <span className="px-2 py-0.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {currentCar.driveTimeFromLausanne}
                        </span>
                      )}
                      {currentCar.sourcePortal && (
                        <span className="px-2 py-0.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-400 text-[11px] inline-flex items-center gap-1">
                          <Globe className="w-3 h-3" /> {currentCar.sourcePortal}
                        </span>
                      )}
                      {currentCar.sourceType === 'email-alert' && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1">
                          <Mail className="w-3 h-3" /> Alerte
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandNote((s) => !s);
                    }}
                    className={`w-full text-left p-2.5 rounded-xl border text-[11px] leading-snug ${
                      currentCar.reliability >= 88
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1.5 mb-0.5 min-w-0">
                      <Gauge className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Fiabilité {currentCar.reliability}/100 • {currentCar.engine}
                      </span>
                    </div>
                    <p className={expandNote ? '' : 'line-clamp-2'}>{currentCar.reliabilityNote}</p>
                  </button>

                  {(currentCar.highlights || []).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {(currentCar.highlights || []).slice(0, 3).map((h, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-[10px] text-slate-300"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-10 rounded-3xl bg-[#11151E] border border-slate-800 text-center space-y-4">
                <Sparkles className="w-10 h-10 text-sky-400 mx-auto" />
                <h3 className="text-lg font-extrabold text-white">Deck terminé !</h3>
                <p className="text-sm text-slate-400">
                  Tu as vu toutes les voitures correspondant à tes filtres actuels. Ajoute une nouvelle annonce dans <b>Veille</b> ou consulte vos <b>Matchs</b>.
                </p>
                <button
                  type="button"
                  onClick={resetMyVotes}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" /> Réinitialiser mes votes
                </button>
              </div>
            )}

            {currentCar && (
              <div className="flex items-center justify-center gap-8 pt-0.5">
                <button
                  type="button"
                  onClick={() => castVote(currentCar, 'nope')}
                  aria-label="Passer"
                  className="w-14 h-14 rounded-full bg-[#11151E] border-2 border-rose-500/60 text-rose-400 hover:bg-rose-500/20 flex items-center justify-center shadow-lg active:scale-90 transition"
                >
                  <X className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  onClick={() => castVote(currentCar, 'like')}
                  aria-label="Liker"
                  className="w-14 h-14 rounded-full bg-[#11151E] border-2 border-sky-400/80 text-sky-400 hover:bg-sky-500/20 flex items-center justify-center shadow-lg active:scale-90 transition"
                >
                  <Heart className="w-7 h-7 fill-sky-400/20" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MATCHS */}
        {tab === 'matches' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white flex items-center gap-2">
                <Flame className="w-5 h-5 text-rose-500" /> Vos Matchs ({matches.length})
              </h2>
              {compareIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Effacer comparateur
                </button>
              )}
            </div>

            {matches.length === 0 ? (
              <div className="p-8 rounded-3xl bg-[#11151E] border border-slate-800 text-center text-sm text-slate-400">
                Aucun match pour le moment. Les votes restent strictement cachés tant que vous n’avez pas tous les deux liké la même voiture.
              </div>
            ) : (
              <div className="space-y-3">
                {matches.map((car) => {
                  const isCompared = compareIds.includes(car.id);
                  const isOutdated = car.status === 'outdated';
                  return (
                    <div
                      key={car.id}
                      className={`rounded-2xl bg-[#11151E] border overflow-hidden ${
                        isOutdated ? 'border-rose-500/40 opacity-80' : 'border-slate-800'
                      }`}
                    >
                      <div className="p-4 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-sky-400">{car.brand} • {car.year}</span>
                            {isOutdated && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-black uppercase tracking-wide">
                                Vendue / expirée
                              </span>
                            )}
                          </div>
                          <div className="font-extrabold text-white mt-0.5">{car.model}</div>
                          <div className="text-xs text-slate-400 mt-1">
                            {formatCHF(car.price)} • {formatKm(car.km)} • {car.trunkLiters || 500} L • {car.driveTimeFromLausanne || car.location}
                          </div>
                          {isOutdated && car.outdatedReason && (
                            <div className="text-[11px] text-rose-300/90 mt-1">{car.outdatedReason}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleCompare(car.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1 shrink-0 ${
                            isCompared
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                              : 'bg-[#0B0F17] border-slate-700 text-slate-300'
                          }`}
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          {isCompared ? 'Sélectionnée' : 'Comparer'}
                        </button>
                      </div>
                      <div className="px-4 pb-3 flex gap-2">
                        <a
                          href={car.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-2 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Voir l’annonce ↗
                        </a>
                        <button
                          type="button"
                          onClick={() => setPhotoModalCar(car)}
                          className="px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5" /> Photo
                        </button>
                        {!isOutdated && (
                          <button
                            type="button"
                            onClick={() => markCarSold(car)}
                            className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1.5"
                          >
                            <Ban className="w-3.5 h-3.5" /> Vendue
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {compareIds.length === 2 && (() => {
              const [c1, c2] = compareIds.map((id) => allCars.find((c) => c.id === id)).filter(Boolean);
              if (!c1 || !c2) return null;
              return (
                <div className="p-4 rounded-2xl bg-[#11151E] border border-sky-500/40 space-y-3">
                  <div className="text-xs font-black uppercase tracking-wider text-sky-400">
                    Duel Comparateur
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[c1, c2].map((c) => (
                      <div key={c.id} className="p-3 rounded-xl bg-[#0B0F17] border border-slate-800 space-y-1.5">
                        <div className="font-bold text-white leading-snug">{c.model}</div>
                        <div className="text-sky-300 font-black">{formatCHF(c.price)}</div>
                        <div className="text-slate-400">{c.year} • {formatKm(c.km)}</div>
                        <div className="text-slate-300">Coffre : {c.trunkLiters || 500} L • {c.drivetrain}</div>
                        <div className="text-sky-300/90">{c.driveTimeFromLausanne || c.location}</div>
                        <div className="text-slate-300">{c.power ? `${c.power} ch • ` : ''}{c.engine}</div>
                        <div className="font-bold text-emerald-400">Fiabilité : {c.reliability}/100</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="p-4 rounded-2xl bg-[#11151E] border border-slate-800 space-y-2.5">
              <div className="text-sm font-extrabold text-white">Checklist visite & essai (partagée)</div>
              <div className="space-y-2">
                {DEFAULT_CHECKLIST.map((item, idx) => {
                  const checked = Boolean(checklist[idx]);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleChecklist(idx)}
                      className="w-full text-left flex items-start gap-2.5 text-xs text-slate-300 hover:text-white"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                      )}
                      <span className={checked ? 'line-through text-slate-500' : ''}>{item}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MES LIKES */}
        {tab === 'likes' && (
          <div className="space-y-3">
            <h2 className="text-lg font-black text-white">Mes Likes ({myLikes.length})</h2>
            <p className="text-xs text-slate-400">
              Mode Blind Voting : tes likes restent privés jusqu’à ce que ton partenaire like aussi la même voiture.
            </p>
            {myLikes.length === 0 ? (
              <div className="p-8 rounded-3xl bg-[#11151E] border border-slate-800 text-center text-sm text-slate-400">
                Tu n’as encore liké aucune voiture.
              </div>
            ) : (
              myLikes.map((car) => (
                <div
                  key={car.id}
                  className={`p-4 rounded-2xl bg-[#11151E] border flex items-center justify-between gap-3 ${
                    car.status === 'outdated' ? 'border-rose-500/40 opacity-75' : 'border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-sky-400">{car.brand} • {car.year}</span>
                      {car.status === 'outdated' && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-black uppercase">
                          Vendue / expirée
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-white text-sm">{car.model}</div>
                    <div className="text-xs text-slate-400">
                      {formatCHF(car.price)} • {formatKm(car.km)} • {car.trunkLiters || 500} L • {car.driveTimeFromLausanne || car.location}
                    </div>
                  </div>
                  <a
                    href={car.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: VEILLE */}
        {tab === 'watch' && (
          <div className="space-y-5">
            {/* DAILY AI SYNC PANEL */}
            <div className="p-4 rounded-2xl bg-[#11151E] border border-sky-500/35 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-sky-400" /> Veille IA quotidienne (07:00 Suisse)
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Scanne les portails suisses via Gemini, extrait les photos et retire les annonces vendues.
                  </p>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleTriggerSyncNow}
                    disabled={isSyncingNow || isAuditing || !user}
                    className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNow ? 'animate-spin' : ''}`} />
                    <span>{isSyncingNow ? 'Recherche…' : 'Synchroniser'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAuditListings}
                    disabled={isAuditing || isSyncingNow || !user}
                    className="px-3 py-1.5 rounded-xl bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 disabled:opacity-50 text-slate-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{isAuditing ? 'Vérification…' : 'Nettoyer liens'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2 rounded-xl bg-[#0B0F17] border border-slate-800">
                  <div className="text-[10px] text-slate-400">Actives IA</div>
                  <div className="font-black text-emerald-400 text-sm">
                    {syncedListings.filter((c) => c.status !== 'outdated').length}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-[#0B0F17] border border-slate-800">
                  <div className="text-[10px] text-slate-400">Vendues / expirées</div>
                  <div className="font-black text-rose-400 text-sm">
                    {syncedListings.filter((c) => c.status === 'outdated').length}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-[#0B0F17] border border-slate-800">
                  <div className="text-[10px] text-slate-400">Dernière maj</div>
                  <div className="font-bold text-slate-200 text-[11px] mt-0.5">
                    {formatSyncTime(syncStatus?.lastSyncAt)}
                  </div>
                </div>
              </div>

              {auditSummary && (
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200">
                  {auditSummary}
                </div>
              )}

              {(syncError || syncStatus?.error) && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                  {syncError || syncStatus?.error}
                </div>
              )}

              <div className="pt-1 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setShowCriteriaEditor((s) => !s)}
                  className="text-xs font-bold text-sky-400 hover:text-sky-300 flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{showCriteriaEditor ? 'Masquer les critères IA' : 'Voir / modifier les critères IA'}</span>
                </button>

                {showCriteriaEditor && (
                  <form onSubmit={handleSaveCriteria} className="mt-3 space-y-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-2 text-base sm:text-xs">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">Coffre min (L)</span>
                        <input
                          type="number"
                          value={criteriaDraft.minTrunkLiters}
                          onChange={(e) => setCriteriaDraft({ ...criteriaDraft, minTrunkLiters: e.target.value })}
                          className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">Prix max (CHF)</span>
                        <input
                          type="number"
                          value={criteriaDraft.maxPrice}
                          onChange={(e) => setCriteriaDraft({ ...criteriaDraft, maxPrice: e.target.value })}
                          className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">Km max</span>
                        <input
                          type="number"
                          value={criteriaDraft.maxKm}
                          onChange={(e) => setCriteriaDraft({ ...criteriaDraft, maxKm: e.target.value })}
                          className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">Année min</span>
                        <input
                          type="number"
                          value={criteriaDraft.minYear}
                          onChange={(e) => setCriteriaDraft({ ...criteriaDraft, minYear: e.target.value })}
                          className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Qualité, marques & fiabilité moteur</span>
                      <textarea
                        rows={3}
                        value={criteriaDraft.qualityNotes}
                        onChange={(e) => setCriteriaDraft({ ...criteriaDraft, qualityNotes: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white text-base sm:text-xs"
                      />
                    </label>
                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {criteriaSaved ? 'Critères enregistrés ✓' : 'Enregistrer les critères pour la veille quotidienne'}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* EMAIL ALERT AUTO-IMPORT PANEL */}
            <div className="p-4 rounded-2xl bg-[#11151E] border border-emerald-500/30 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-emerald-400" /> Alertes Email Portails (AutoScout24 / Comparis)
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Importe automatiquement vos alertes Gmail officielles (100% des nouvelles annonces + photos) et filtre coffre ≥ 470 L &amp; moteur fiable.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[#0B0F17] border border-slate-800">
                <span className="text-slate-400">Dernier import email</span>
                <span className="font-bold text-slate-200">
                  {syncStatus?.lastEmailIngestAt
                    ? `${formatSyncTime(syncStatus.lastEmailIngestAt)} (+${syncStatus.lastEmailAddedCount || 0})`
                    : 'En attente de la 1re alerte'}
                </span>
              </div>

              {(emailIngestError || syncStatus?.lastEmailError) && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                  {emailIngestError || syncStatus?.lastEmailError}
                </div>
              )}

              {emailIngestMsg && (
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200">
                  {emailIngestMsg}
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowEmailPaste((s) => !s)}
                className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showEmailPaste ? 'Masquer l’import manuel' : 'Coller un email d’alerte manuellement'}</span>
              </button>

              {showEmailPaste && (
                <form onSubmit={handleManualEmailIngest} className="space-y-2">
                  <textarea
                    rows={4}
                    required
                    placeholder="Collez ici le texte + les liens d’un email d’alerte AutoScout24 / Comparis / Autolina…"
                    value={emailPasteText}
                    onChange={(e) => setEmailPasteText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white text-base sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={isIngestingEmail || !user}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs"
                  >
                    {isIngestingEmail ? 'Analyse & import en cours…' : 'Extraire & ajouter au deck'}
                  </button>
                </form>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#11151E] border border-slate-800 space-y-3">
              <h2 className="text-sm font-extrabold text-white">Portails suisses pré-filtrés (≥470 L, Essence, &lt;35k CHF)</h2>
              <div className="grid grid-cols-1 gap-2 text-xs">
                {SWISS_PORTAL_LINKS.map((link, idx) => (
                  <a
                    key={idx}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-3 rounded-xl bg-[#0B0F17] border border-slate-800 hover:border-sky-400/40 text-sky-300 font-semibold flex items-center justify-between"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-4 h-4 shrink-0 ml-2" />
                  </a>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleAddCustomCar}
              className="p-4 rounded-2xl bg-[#11151E] border border-sky-500/35 space-y-3"
            >
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-sky-400" /> Ajouter une annonce par lien
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Collez simplement le lien — l’app remplit le reste automatiquement.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="url"
                  required={!showManualFields}
                  placeholder="https://www.autoscout24.ch/fr/d/..."
                  value={newCar.url}
                  onChange={(e) => {
                    setNewCar({ ...newCar, url: e.target.value });
                    setAutofillError('');
                  }}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#0B0F17] border border-slate-700 text-white text-base sm:text-xs"
                />
                <button
                  type="button"
                  disabled={!newCar.url.trim() || !user || autofillLoading}
                  onClick={handleAutofillFromUrl}
                  className="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${autofillLoading ? 'animate-spin' : ''}`} />
                  <span>{autofillLoading ? 'Analyse…' : 'Remplir'}</span>
                </button>
              </div>

              {autofillError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                  {autofillError}
                </div>
              )}

              {autofillNote && (
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200">
                  {autofillNote}
                </div>
              )}

              {!showManualFields && (
                <button
                  type="button"
                  onClick={() => setShowManualFields(true)}
                  className="text-[11px] text-slate-400 hover:text-slate-200 underline"
                >
                  Ou remplir les champs manuellement
                </button>
              )}

              {showManualFields && (
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  {newCar.image && (
                    <div className="rounded-xl overflow-hidden border border-emerald-500/40 h-32 bg-[#0B0F17]">
                      <img src={newCar.image} alt="Aperçu" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-base sm:text-xs">
                    <input
                      type="text"
                      placeholder="Marque (ex. BMW)"
                      value={newCar.brand}
                      onChange={(e) => setNewCar({ ...newCar, brand: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Modèle (ex. 330i xDrive Touring)"
                      value={newCar.model}
                      onChange={(e) => setNewCar({ ...newCar, model: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="number"
                      placeholder="Prix CHF"
                      value={newCar.price}
                      onChange={(e) => setNewCar({ ...newCar, price: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="number"
                      placeholder="Kilométrage"
                      value={newCar.km}
                      onChange={(e) => setNewCar({ ...newCar, km: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="number"
                      placeholder="Année"
                      value={newCar.year}
                      onChange={(e) => setNewCar({ ...newCar, year: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="number"
                      placeholder="Coffre (L)"
                      value={newCar.trunkLiters}
                      onChange={(e) => setNewCar({ ...newCar, trunkLiters: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="text"
                      placeholder="Transmission (4x4 xDrive)"
                      value={newCar.drivetrain}
                      onChange={(e) => setNewCar({ ...newCar, drivetrain: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                    <input
                      type="text"
                      placeholder="Lieu (ex. Berne BE)"
                      value={newCar.location}
                      onChange={(e) => setNewCar({ ...newCar, location: e.target.value })}
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Trajet depuis Lausanne (ex. ~1h10 de Lausanne)"
                    value={newCar.driveTimeFromLausanne}
                    onChange={(e) => setNewCar({ ...newCar, driveTimeFromLausanne: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-white text-base sm:text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider transition"
                  >
                    Ajouter au deck partagé
                  </button>
                </div>
              )}
            </form>
          </div>
        )}

        {/* TAB 5: COCKPIT & COMPTE GOOGLE */}
        {tab === 'profile' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#11151E] border border-slate-800 space-y-3">
              {user && (
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-3 min-w-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Profil'}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full border border-sky-400/50"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-sky-500/20 flex items-center justify-center text-sky-300 font-bold">
                        {(user.email || 'U')[0].toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{user.displayName || 'Compte Google'}</div>
                      <div className="text-xs text-slate-400 truncate">{user.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="px-3 py-1.5 rounded-xl bg-[#0B0F17] border border-slate-700 text-xs font-bold text-slate-300 hover:text-white flex items-center gap-1.5 shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sortir
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400">Appareil configuré pour</div>
                  <div className="text-lg font-black text-white">
                    {role === 'moi' ? 'Moi (Pilote 1)' : 'Mon copain (Pilote 2)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(STORAGE_KEYS.role);
                    setRole('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#0B0F17] border border-slate-700 text-xs font-bold text-slate-300"
                >
                  Changer
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0F17] border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">Code salon synchronisé</div>
                  <div className="font-mono font-bold text-sky-400">{roomCode}</div>
                </div>
                <button
                  type="button"
                  onClick={copyShareUrl}
                  className="px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center gap-1.5"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? 'Lien copié' : 'Copier lien'}
                </button>
              </div>

              <div className="text-xs text-slate-400">
                Statut Cloud :{' '}
                {syncOnline ? (
                  <span className="text-emerald-400 font-bold">Firebase Auth + Firestore connectés (mode production)</span>
                ) : permissionDenied ? (
                  <span className="text-rose-400 font-bold">Accès Firestore refusé pour {user?.email}</span>
                ) : (
                  <span className="text-amber-400 font-bold">Mode Local (ajoutez les 6 variables VITE_FIREBASE_* sur Vercel)</span>
                )}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#11151E] border border-slate-800 space-y-3">
              <div className="text-sm font-extrabold text-white">Éclairage d’ambiance cockpit</div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(AMBIENT_THEMES).map(([k, t]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setThemeKey(k)}
                    className={`p-3 rounded-xl border text-left text-xs font-bold flex items-center gap-2 ${
                      themeKey === k
                        ? 'bg-slate-800 border-white/40 text-white'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: t.accent }} />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={resetMyVotes}
              className="w-full py-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" /> Réinitialiser mes votes
            </button>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-40 bg-[#080A0F]/95 backdrop-blur-xl border-t border-slate-800/90 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-lg mx-auto grid grid-cols-5 py-2">
          {[
            { id: 'swipe', label: 'Swipe', icon: Gauge },
            { id: 'matches', label: 'Matchs', icon: Flame, badge: matches.length },
            { id: 'likes', label: 'Likes', icon: Heart },
            { id: 'watch', label: 'Veille', icon: Plus },
            { id: 'profile', label: 'Cockpit', icon: User },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center gap-1 py-1 text-[11px] font-bold transition ${
                  active ? 'text-sky-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="absolute top-0 right-3 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-black">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* MATCH CELEBRATION MODAL */}
      {matchModalCar && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto">
          <div className="w-full max-w-sm rounded-3xl bg-[#11151E] border border-sky-400/50 overflow-hidden shadow-2xl">
            <div className="h-1.5 m-stripe" />
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-400 flex items-center justify-center mx-auto">
                <Flame className="w-8 h-8" />
              </div>
              <div>
                <div className="text-xs font-black uppercase tracking-widest text-sky-400">
                  C’est un Match !
                </div>
                <h3 className="text-xl font-black text-white mt-1">{matchModalCar.model}</h3>
                <p className="text-sm text-slate-400 mt-1">
                  {formatCHF(matchModalCar.price)} • {matchModalCar.location}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <a
                  href={matchModalCar.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" /> Ouvrir l’annonce ↗
                </a>
                <button
                  type="button"
                  onClick={() => setMatchModalCar(null)}
                  className="w-full py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  Continuer à swiper
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHOTO IMPORT / URL MODAL */}
      {photoModalCar && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto">
          <div className="w-full max-w-sm rounded-3xl bg-[#11151E] border border-slate-700 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-white text-sm">Photo réelle — {photoModalCar.brand}</h3>
              <button
                type="button"
                onClick={() => setPhotoModalCar(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {user && photoModalCar.url && (
              <button
                type="button"
                disabled={photoSaving || previewFetching}
                onClick={async () => {
                  setPreviewFetching(true);
                  setPhotoError('');
                  const res = await fetchListingPreviewImage(photoModalCar.url);
                  if (res.image) {
                    setPhotoSaving(true);
                    await saveCarPhoto(photoModalCar.id, res.image);
                    setPhotoSaving(false);
                    setPhotoModalCar(null);
                  } else if (res.error) {
                    setPhotoError(res.error);
                  }
                  setPreviewFetching(false);
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <Globe className="w-4 h-4" />
                <span>{previewFetching ? 'Extraction en cours…' : 'Extraire la vraie photo depuis l’annonce'}</span>
              </button>
            )}

            <label className="block w-full p-4 rounded-2xl border-2 border-dashed border-sky-500/40 bg-sky-500/10 text-center cursor-pointer hover:bg-sky-500/15 transition">
              <Upload className="w-6 h-6 text-sky-400 mx-auto mb-1.5" />
              <div className="text-xs font-bold text-white">
                {photoSaving ? 'Compression & synchronisation…' : 'Importer une capture d’écran / photo'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Compressée automatiquement et visible sur vos 2 téléphones
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoFileChange}
                disabled={photoSaving}
                className="hidden"
              />
            </label>

            <form onSubmit={handlePhotoUrlSubmit} className="space-y-2">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" /> Ou coller l’URL directe d’une image :
              </div>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={photoUrlInput}
                  onChange={(e) => setPhotoUrlInput(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0B0F17] border border-slate-700 text-base sm:text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={photoSaving}
                  className="px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold"
                >
                  OK
                </button>
              </div>
            </form>

            {photoError && <div className="text-xs text-rose-400">{photoError}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
