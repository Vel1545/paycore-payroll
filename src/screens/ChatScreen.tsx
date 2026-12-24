import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  Alert,
  Modal,
  Keyboard,
  LayoutAnimation,
  Pressable,
  AppState,
  Image,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Linking from "expo-linking";
import { useIsFocused } from "@react-navigation/native";
import {
  ChevronLeft,
  Send,
  Paperclip,
  Megaphone,
  MessageSquare,
  FileText,
  CheckCheck,
  PlusCircle,
  Plus,
  Users,
  Trash2,
  Check,
  Pin,
  X,
  User,
  Download,
  Globe,
  Building2,
  Lock,
  AtSign,
  Search,
  Pencil,
  Copy,
  Ban,
  ChevronDown,
  ChevronRight,
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { withAuthToken } from "../services/apiAuth";
import { useChatUnread } from "../utils/Usechatunread";
import { playChatSound } from "../utils/chatSound";
import { setActiveChatRoom } from "../constants/Notifications";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { nativeFilePart } from "../utils/uploadPart";

interface ChatScreenProps {
  navigation: {
    goBack: () => void;
    navigate: (screen: string) => void;
    canGoBack?: () => boolean;
    setParams?: (params: Record<string, any>) => void;
  };
  userSession?: {
    empId: string;
    isAdmin: boolean;
  };
  route?: { params?: { roomId?: string } }; // set when the user taps a chat push notification
}

interface Message {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: string;
  attachment?: {
    name: string;
    sizeMb: number;
    type: string;
    url?: string;
  };
  isSelf: boolean;
  sentAtMs?: number;        // for "edit within 15 minutes" and the day dividers
  editedAt?: string | null;
  deletedAt?: string | null;
}

// Own messages can be edited / deleted for everyone this long after sending (the server checks it too)
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const COMPOSER_MIN_H = 42;
const COMPOSER_MAX_H = 140; // about 6 lines, then the box scrolls

const dayLabel = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

interface Announcement {
  id: string | number;
  title: string;
  content: string;
  postedBy: string;
  date: string;
  priority: "High" | "Normal" | "Urgent";
  pinned?: boolean;
  teams?: { id: string; name: string }[];       // empty = sent to everyone
  tagged?: { empId: string; name: string }[];   // people tagged with @
  attachments?: AnnAttachment[];                // images / documents posted with the notice
}

// A file attached to an announcement. url = "/api/workspace/announcements/attachments/<id>" (checked on the server)
interface AnnAttachment {
  id: number;
  name: string;
  type?: string;
  sizeMb?: number;
  isImage?: boolean;
  url: string;
}

// A file the admin picked for a new notice (web keeps the File object)
interface PickedAnnFile {
  name: string;
  size: number;
  mimeType: string;
  uri: string;
  file?: any;
}

const MAX_ANN_FILES = 5;
const MAX_ANN_FILE_MB = 10;
const ANN_FILE_EXTS = ["jpg", "jpeg", "png", "webp", "gif", "heic", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"];
const extOfName = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");

// A real employee, loaded from the server (user_configs)
interface Person {
  empId: string;
  name: string;
  department?: string | null;
  designation?: string | null; // only in the group member list
  isAdmin?: boolean;           // only in the group member list
}

// GENERAL = everyone, DEPARTMENT = that department, CUSTOM = private group made by an admin
interface Channel {
  id: string;
  name: string;
  type: "GENERAL" | "DEPARTMENT" | "CUSTOM";
  isPrivate: boolean;
  isCustom: boolean;
  memberCount: number;
  canDelete: boolean;
}

interface InboxItem {
  roomId: string;
  partner: Person;
  lastMessage: string;
}

const API_BASE_URL = `${BASE_HOST}/api/workspace`;

// Files in our bucket come back as "/api/workspace/file?key=...": make it a full link with who is opening it
// (the server checks room membership). Older messages keep their full https link unchanged.
const attachmentLink = (raw: string | undefined | null, empId: string): string | undefined => {
  if (!raw) return undefined;
  if (!raw.startsWith("/")) return raw;
  return `${BASE_HOST}${raw}${raw.includes("?") ? "&" : "?"}empId=${encodeURIComponent(empId)}`;
};

const MAX_FILE_SIZE_MB = 10;
const POLL_MESSAGES_MS = 5000; // open chat refreshes every 5 seconds
const POLL_LISTS_MS = 60000; // groups, people, inbox and notices refresh every minute

const notify = (title: string, msg: string) =>
  Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);

const dmRoomId = (a: string, b: string) => [a, b].sort().join("_");

const readError = async (res: Response, fallback: string) => {
  try {
    const j = await res.json();
    return j?.error || fallback;
  } catch {
    return fallback;
  }
};

export default function ChatScreen({ navigation, userSession, route }: ChatScreenProps) {
  const { isWebDesktop } = useResponsive();
  const isFocused = useIsFocused();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();

  const isAdmin = userSession?.isAdmin ?? false;
  const currentEmpId = (userSession?.empId || "").trim();
  const empQuery = encodeURIComponent(currentEmpId);

  // unread numbers per room (also the Chats icon and the phone's app icon)
  const { rooms: unreadRooms, refresh: refreshUnread } = useChatUnread(currentEmpId, isFocused);
  const lastMsgId = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<"channels" | "announcements">("channels");
  const [chatType, setChatType] = useState<"groups" | "direct">("groups");
  const [activeConversation, setActiveConversation] = useState<string>("general");
  const [activeDirectUser, setActiveDirectUser] = useState<Person | null>(null);
  // false = the list (groups and people), true = one full chat open (like WhatsApp)
  const [chatOpen, setChatOpen] = useState(false);

  const [inputText, setInputText] = useState("");
  const [inputHeight, setInputHeight] = useState(COMPOSER_MIN_H); // web only: grows with the lines typed (phones grow by themselves)
  const scrollViewRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null); // my message being edited in the composer
  const [menuMsg, setMenuMsg] = useState<Message | null>(null);       // long-press / hover menu of a message
  const [hoverMsgId, setHoverMsgId] = useState<string | null>(null);  // website: shows the small menu button
  const [kbLift, setKbLift] = useState(0);                            // phone: room taken by the keyboard
  const chatAreaRef = useRef<View>(null);
  const [, setNowTick] = useState(0);                                 // re-checks the 15 minute edit window
  const insets = useSafeAreaInsets();

  // Real data from the server
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [directory, setDirectory] = useState<Person[]>([]);
  const [roomMembers, setRoomMembers] = useState<Person[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [extraDmPartners, setExtraDmPartners] = useState<Person[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    sizeMb: number;
    type: string;
    uri?: string;
    rawFile?: any;
  } | null>(null);

  const [showMemberList, setShowMemberList] = useState(false);
  // Group members panel
  const [memberFilter, setMemberFilter] = useState("");
  const [pickedMember, setPickedMember] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [addIds, setAddIds] = useState<string[]>([]);
  const [addSearch, setAddSearch] = useState("");
  const [memberBusy, setMemberBusy] = useState(false);
  const [showMentionSuggestions, setShowMentionSuggestions] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");

  // Admin: create group
  const [showNewChannelModal, setShowNewChannelModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);

  // New direct message
  const [showDmModal, setShowDmModal] = useState(false);
  const [listQuery, setListQuery] = useState(""); // search box above the chat list
  const [dmSearch, setDmSearch] = useState("");

  // Announcements
  const [showNewAnnouncementModal, setShowNewAnnouncementModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newPriority, setNewPriority] = useState<"Normal" | "High" | "Urgent">("Normal");
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  // Who the notice is for: no team and no tag = everyone
  const [annTeamIds, setAnnTeamIds] = useState<string[]>([]);
  const [annTagged, setAnnTagged] = useState<Person[]>([]);
  const [annMentionQuery, setAnnMentionQuery] = useState<string | null>(null);
  const [annFiles, setAnnFiles] = useState<PickedAnnFile[]>([]);
  const [postingNotice, setPostingNotice] = useState(false);

  // Newest request wins: an older, slower response can never replace the room that is open now
  const roomSeq = useRef(0);
  const membersSeq = useRef(0);
  // the room open right now (read after an await, where the state value in the closure may be old)
  const openRoomNow = useRef(activeConversation);
  openRoomNow.current = activeConversation;

  const me = directory.find((p) => p.empId === currentEmpId) || null;
  const myName = me?.name || "";
  const currentChannel = channels.find((c) => c.id === activeConversation) || null;

  // ----------------------------- data loading -----------------------------
  const loadDirectory = async () => {
    if (!currentEmpId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/directory?empId=${empQuery}`, { cache: "no-store" });
      const data = await res.json();
      if (Array.isArray(data)) setDirectory(data as Person[]);
    } catch {
      console.log("Directory fetch failed");
    }
  };

  const loadChannels = async () => {
    if (!currentEmpId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/channels?empId=${empQuery}`, { cache: "no-store" });
      const data = await res.json();
      if (Array.isArray(data)) {
        setChannels(data as Channel[]);
        setChannelsLoaded(true);
      }
    } catch {
      console.log("Channels fetch failed");
    }
  };

  const loadInbox = async () => {
    if (!currentEmpId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/inbox?empId=${empQuery}`, { cache: "no-store" });
      const data = await res.json();
      if (Array.isArray(data)) {
        setInbox(
          data.map((d: any) => ({
            roomId: d.roomId,
            partner: { empId: d.empId, name: d.name, department: d.department },
            lastMessage: (d.lastMessage || "").replace(/\n/g, " "),
          }))
        );
      }
    } catch {
      console.log("Inbox fetch failed");
    }
  };

  const loadRoomMembers = async (roomId: string) => {
    const seq = ++membersSeq.current;
    try {
      const res = await fetch(`${API_BASE_URL}/channels/${encodeURIComponent(roomId)}/members?empId=${empQuery}`, {
        cache: "no-store",
      });
      if (seq !== membersSeq.current) return;
      if (!res.ok) {
        setRoomMembers([]);
        return;
      }
      const data = await res.json();
      if (seq === membersSeq.current && Array.isArray(data)) setRoomMembers(data as Person[]);
    } catch {
      console.log("Members fetch failed");
    }
  };

  const fetchRoomMessages = async (roomId: string) => {
    if (!currentEmpId) return;
    const seq = ++roomSeq.current;
    try {
      const res = await fetch(`${API_BASE_URL}/chat/${encodeURIComponent(roomId)}?empId=${empQuery}`, {
        cache: "no-store",
      });
      if (seq !== roomSeq.current) return;
      if (res.status === 403) {
        setRoomError("You are not a member of this group.");
        setMessages([]);
        return;
      }
      const data = await res.json();
      if (seq !== roomSeq.current) return;
      if (!Array.isArray(data)) return;

      const formatted: Message[] = data.map((m: any) => ({
        id: m.id ? m.id.toString() : `${roomId}-${m.createdAt}-${m.senderEmpId}`,
        channelId: m.channelId || roomId,
        senderId: m.senderEmpId,
        senderName: m.senderName || m.senderEmpId,
        text: m.message || "",
timestamp: m.createdAt ? new Date(m.createdAt).toLocaleString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) : "Just now",
        attachment:
          m.attachmentName || m.attachment_name
            ? {
                name: m.attachmentName || m.attachment_name,
                sizeMb: m.attachmentSize || m.attachment_size || 1.0,
                type: m.attachmentType || m.attachment_type || "application/pdf",
                url: attachmentLink(m.attachmentUrl || m.attachment_url, currentEmpId),
              }
            : undefined,
        isSelf: m.senderEmpId === currentEmpId,
        sentAtMs: m.createdAt ? new Date(m.createdAt).getTime() : undefined,
        editedAt: m.editedAt || null,
        deletedAt: m.deletedAt || null,
      }));

      setRoomError(null);
      // a new message from someone else in the open room: soft sound
      const newest = formatted[formatted.length - 1];
      if (newest && lastMsgId.current !== null && newest.id !== lastMsgId.current && !newest.isSelf) playChatSound();
      lastMsgId.current = newest ? newest.id : null;
      refreshUnread(); // this room is now read
      // keep the same array when nothing is new, so the screen does not jump every 5 seconds
      // (an edited or deleted message counts as new too)
      const same = (a: Message, b: Message) =>
        a.id === b.id && a.text === b.text && a.editedAt === b.editedAt && a.deletedAt === b.deletedAt;
      setMessages((prev) =>
        prev.length === formatted.length && prev.every((p, i) => same(p, formatted[i])) ? prev : formatted
      );
    } catch (e) {
      console.log("Chat fetch error:", e);
    }
  };

  const fetchAnnouncementsFromDb = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/announcements?empId=${encodeURIComponent(currentEmpId)}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        const formatted: Announcement[] = data.map((a: any) => ({
          id: a.id,
          title: a.title,
          content: a.content,
          postedBy: a.postedByName || a.posted_by_name || a.postedByEmpId || "System Administrator",
          date:
            a.createdAt || a.created_at
              ? new Date(a.createdAt || a.created_at).toLocaleDateString([], {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "Today",
          priority: a.category === "URGENT" ? "Urgent" : a.category === "POLICY" ? "High" : "Normal",
          pinned: a.pinned || a.is_pinned || false,
          teams: Array.isArray(a.targetChannels) ? a.targetChannels : [],
          tagged: Array.isArray(a.mentions) ? a.mentions : [],
          attachments: Array.isArray(a.attachments) ? a.attachments : [],
        }));
        setAnnouncements(formatted);
      }
    } catch (e) {
      console.log("Announcements fetch failed:", e);
    }
  };

  // ----------------------------- effects -----------------------------
  // Initial load and one-minute refresh of the lists
  useEffect(() => {
    if (!currentEmpId) return;
    loadDirectory();
    loadChannels();
    loadInbox();
    fetchAnnouncementsFromDb();
    if (!isFocused) return;
    const id = setInterval(() => {
      if (AppState.currentState !== "active") return;
      loadChannels();
      loadInbox();
      fetchAnnouncementsFromDb();
    }, POLL_LISTS_MS);
    return () => clearInterval(id);
  }, [currentEmpId, isFocused]);

  // The open group was deleted or is no longer visible: move to the first group that is
  useEffect(() => {
    if (!channelsLoaded || chatType !== "groups" || channels.length === 0) return;
    if (!channels.some((c) => c.id === activeConversation)) setActiveConversation(channels[0].id);
  }, [channels, channelsLoaded, chatType, activeConversation]);

  // Switching room: clear the old room at once (never show the previous room's messages) and load the new one
  useEffect(() => {
    if (activeTab !== "channels" || !currentEmpId || !chatOpen) return;
    setMessages([]);
    lastMsgId.current = null;
    setRoomError(null);
    setShowMemberList(false);
    setShowMentionSuggestions(false);
    fetchRoomMessages(activeConversation);
    if (chatType === "groups") {
      setRoomMembers([]);
      loadRoomMembers(activeConversation);
    } else {
      setRoomMembers([]);
    }
  }, [activeConversation, activeTab, currentEmpId, chatOpen]);

  // tell the push handler which room is open (no banner for it); cleared when leaving
  useEffect(() => {
    setActiveChatRoom(isFocused && activeTab === "channels" && chatOpen ? activeConversation : "");
    return () => setActiveChatRoom("");
  }, [activeConversation, activeTab, isFocused, chatOpen]);

  const inChat = activeTab === "channels" && chatOpen;
  const phoneChat = inChat && !isWebDesktop;

  // phone: hide the bottom tab bar while a chat is open, so the composer can sit at the bottom (like WhatsApp)
  useEffect(() => {
    if (isWebDesktop) return;
    navigation.setParams?.({ chatOpen: phoneChat && isFocused ? 1 : undefined });
  }, [phoneChat, isFocused, isWebDesktop]);

  // phone: lift the chat above the keyboard. The app is edge-to-edge, so the window does not shrink for the
  // keyboard; we measure where the chat area really ends on the screen and pad it by the part the keyboard covers.
  useEffect(() => {
    if (Platform.OS === "web" || !inChat) {
      setKbLift(0);
      return;
    }
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const animate = (duration?: number) => {
      if (Platform.OS === "ios")
        LayoutAnimation.configureNext({
          duration: duration || 250,
          update: { type: LayoutAnimation.Types.keyboard },
        });
    };
    const onShow = Keyboard.addListener(showEvt, (e) => {
      const kbTop = e.endCoordinates.screenY;
      const node = chatAreaRef.current;
      if (!node) return;
      node.measureInWindow((_x, y, _w, h) => {
        const lift = Math.max(0, Math.round(y + h - kbTop));
        animate(e.duration);
        setKbLift(lift);
        setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 60);
      });
    });
    const onHide = Keyboard.addListener(hideEvt, (e) => {
      animate(e?.duration);
      setKbLift(0);
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, [inChat]);

  // website: grow the box with the text (1 to about 6 lines). Phones grow the box by themselves.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el: any = inputRef.current;
    if (!el?.style) return;
    const old = el.style.height;
    el.style.height = "0px";
    const h = Math.min(COMPOSER_MAX_H, Math.max(COMPOSER_MIN_H, Math.ceil(el.scrollHeight)));
    el.style.height = old;
    setInputHeight(h);
  }, [inputText, inChat]);

  // the Edit / Delete choice disappears 15 minutes after sending: re-check every 30 seconds
  useEffect(() => {
    if (!inChat) return;
    const t = setInterval(() => setNowTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, [inChat]);

  // leaving or switching the room ends an edit
  useEffect(() => {
    if (editingMsg) setInputText("");
    setEditingMsg(null);
    setMenuMsg(null);
  }, [activeConversation, chatOpen]);

  // opened from a chat push notification: go straight to that room
  useEffect(() => {
    const id = route?.params?.roomId;
    if (!id || !currentEmpId) return;
    setActiveTab("channels");
    if (id.includes("_")) {
      const other = id.split("_").find((x) => x !== currentEmpId) || "";
      const person = directory.find((p) => p.empId === other);
      if (person) handleSelectDirectUser(person);
    } else {
      handleSelectChannel(id);
    }
  }, [route?.params?.roomId, currentEmpId, directory.length]);

  // Live refresh of the open chat
  useEffect(() => {
    if (activeTab !== "channels" || !currentEmpId || !isFocused || !chatOpen) return;
    const id = setInterval(() => {
      if (AppState.currentState === "active") fetchRoomMessages(activeConversation);
    }, POLL_MESSAGES_MS);
    return () => clearInterval(id);
  }, [activeConversation, activeTab, currentEmpId, isFocused, chatOpen]);

  useEffect(() => {
    if (activeTab === "channels") {
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages, activeTab]);

  // ----------------------------- derived data -----------------------------
  const otherDirectory = useMemo(() => directory.filter((p) => p.empId !== currentEmpId), [directory, currentEmpId]);

  const departments = useMemo(
    () =>
      Array.from(new Set(otherDirectory.map((p) => (p.department || "").trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [otherDirectory]
  );

  // People shown as direct-message chips: everyone with a conversation, plus ones started this session
  const dmPartners = useMemo(() => {
    const list: { person: Person; last: string }[] = inbox.map((i) => ({ person: i.partner, last: i.lastMessage }));
    for (const p of extraDmPartners) {
      if (!list.some((x) => x.person.empId === p.empId)) list.unshift({ person: p, last: "" });
    }
    return list;
  }, [inbox, extraDmPartners]);

  // Tag suggestions: members of the open group (not yourself)
  const mentionCandidates = useMemo(
    () => (chatType === "groups" ? roomMembers.filter((m) => m.empId !== currentEmpId) : []),
    [roomMembers, chatType, currentEmpId]
  );

  // One pattern for every employee name, used to highlight @Name in messages
  const mentionRegex = useMemo(() => {
    const names = directory
      .map((p) => (p.name || "").trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    if (!names.length) return null;
    const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`(@(?:${escaped.join("|")}))`, "g");
  }, [directory]);

  // ----------------------------- actions -----------------------------
  const handleSelectDirectUser = (person: Person) => {
    setChatType("direct");
    setActiveDirectUser(person);
    setExtraDmPartners((prev) => (prev.some((x) => x.empId === person.empId) ? prev : [person, ...prev]));
    setActiveConversation(dmRoomId(currentEmpId, person.empId));
    setChatOpen(true);
    setShowDmModal(false);
    setDmSearch("");
  };

  const handleSelectChannel = (channelId: string) => {
    setChatType("groups");
    setActiveDirectUser(null);
    setActiveConversation(channelId);
    setChatOpen(true);
  };

  const closeChat = () => {
    setChatOpen(false);
    setShowMemberList(false);
    setShowMentionSuggestions(false);
    refreshUnread();
    loadInbox();
  };

  const handlePickDeviceDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const file = result.assets[0];
      const fileSizeMb = file.size ? file.size / (1024 * 1024) : 0.5;

      if (fileSizeMb > MAX_FILE_SIZE_MB) {
        notify("Upload Restricted", `File (${fileSizeMb.toFixed(1)} MB) exceeds allowed limit of ${MAX_FILE_SIZE_MB} MB.`);
        return;
      }

      setPendingAttachment({
        name: file.name,
        sizeMb: parseFloat(fileSizeMb.toFixed(1)),
        type: file.mimeType || "application/octet-stream",
        uri: file.uri,
        rawFile: (file as any).file || null,
      });
    } catch (err) {
      notify("Picker Error", "Could not open storage.");
    }
  };

  const handleSendMessage = async () => {
    if (editingMsg) return saveEdit();
    if (!inputText.trim() && !pendingAttachment) return;
    if (roomError || !currentEmpId) return;

    const textPayload = inputText.trim();
    const filePayload = pendingAttachment;
    const room = activeConversation;

    setInputText("");
    setInputHeight(COMPOSER_MIN_H);
    setPendingAttachment(null);
    setShowMentionSuggestions(false);

    // not sent: put the text / file back in the box (same room, and only if nothing new was typed meanwhile)
    const restoreDraft = () => {
      if (openRoomNow.current !== room) return;
      setInputText((cur) => (cur ? cur : textPayload));
      setPendingAttachment((cur: any) => cur ?? filePayload);
    };

    try {
      let res: Response;
      if (filePayload) {
        const formData = new FormData();
        formData.append("empId", currentEmpId);
        formData.append("message", textPayload);

        if (Platform.OS === "web") {
          if (filePayload.rawFile) {
            formData.append("file", filePayload.rawFile, filePayload.name);
          } else if (filePayload.uri) {
            const response = await fetch(filePayload.uri);
            const blob = await response.blob();
            formData.append("file", blob, filePayload.name);
          }
        } else {
          formData.append("file", {
            uri: Platform.OS === "ios" ? filePayload.uri?.replace("file://", "") : filePayload.uri,
            name: filePayload.name,
            type: filePayload.type || "application/octet-stream",
          } as any);
        }

        res = await fetch(`${API_BASE_URL}/chat/${encodeURIComponent(room)}/upload`, {
          method: "POST",
          body: formData,
          headers: { Accept: "application/json" },
        });
      } else {
        res = await fetch(`${API_BASE_URL}/chat/${encodeURIComponent(room)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ empId: currentEmpId, message: textPayload }),
        });
      }

      if (!res.ok) {
        restoreDraft();
        notify("Not sent", await readError(res, "Could not send the message."));
        return;
      }
      fetchRoomMessages(room);
      if (chatType === "direct") loadInbox();
    } catch (error) {
      restoreDraft();
      notify("Error", "Could not send message or upload file.");
    }
  };

  // ----------------------------- edit / delete my message -----------------------------
  const canChange = (m: Message) =>
    m.isSelf && !m.deletedAt && !!m.sentAtMs && Date.now() - m.sentAtMs < EDIT_WINDOW_MS && /^\d+$/.test(m.id);

  const startEdit = (m: Message) => {
    setMenuMsg(null);
    setPendingAttachment(null);
    setEditingMsg(m);
    setInputText(m.text);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const cancelEdit = () => {
    setEditingMsg(null);
    setInputText("");
    setInputHeight(COMPOSER_MIN_H);
  };

  const saveEdit = async () => {
    const m = editingMsg;
    if (!m) return;
    const text = inputText.trim();
    if (!text && !m.attachment) {
      notify("Empty message", "Type something, or delete the message instead.");
      return;
    }
    if (text === m.text.trim()) {
      cancelEdit();
      return;
    }
    const room = activeConversation;
    try {
      const res = await fetch(
        `${API_BASE_URL}/chat/${encodeURIComponent(room)}/messages/${encodeURIComponent(m.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ empId: currentEmpId, message: text }),
        }
      );
      if (!res.ok) {
        notify("Not saved", await readError(res, "Could not edit the message."));
        return;
      }
      cancelEdit();
      fetchRoomMessages(room);
    } catch {
      notify("Error", "Could not edit the message.");
    }
  };

  const deleteMessage = async (m: Message) => {
    setMenuMsg(null);
    const room = activeConversation;
    const go = async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/chat/${encodeURIComponent(room)}/messages/${encodeURIComponent(m.id)}?empId=${empQuery}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          notify("Not deleted", await readError(res, "Could not delete the message."));
          return;
        }
        if (editingMsg?.id === m.id) cancelEdit();
        fetchRoomMessages(room);
        if (chatType === "direct") loadInbox();
      } catch {
        notify("Error", "Could not delete the message.");
      }
    };
    if (Platform.OS === "web") {
      if (window.confirm("Delete this message for everyone?")) go();
    } else {
      Alert.alert("Delete message?", "It will be removed for everyone in this chat.", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: go },
      ]);
    }
  };

  const copyMessage = async (m: Message) => {
    setMenuMsg(null);
    try {
      await Clipboard.setStringAsync(m.text);
    } catch {
      /* nothing to do */
    }
  };

  // ----------------------------- @tagging -----------------------------
  const handleInputChange = (text: string) => {
    setInputText(text);
    const match = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (match && mentionCandidates.length > 0) {
      setMentionQuery(match[1].toLowerCase());
      setShowMentionSuggestions(true);
    } else {
      setShowMentionSuggestions(false);
    }
  };

  const handleSelectMention = (member: Person) => {
    setInputText((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${member.name} `));
    setShowMentionSuggestions(false);
  };

  const filteredMentions = mentionCandidates
    .filter(
      (m) =>
        m.name.toLowerCase().includes(mentionQuery) || m.empId.toLowerCase().includes(mentionQuery)
    )
    .slice(0, 6);

  // ----------------------------- groups (admin) -----------------------------
  const openCreateGroup = () => {
    setNewChannelName("");
    setSelectedIds([]);
    setMemberSearch("");
    setShowNewChannelModal(true);
  };

  const toggleUserSelection = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const addWholeDepartment = (dept: string) => {
    const ids = otherDirectory.filter((p) => (p.department || "").trim() === dept).map((p) => p.empId);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const handleCreateChannel = async () => {
    if (!isAdmin) return;
    if (!newChannelName.trim()) {
      notify("Required", "Please enter a group name.");
      return;
    }
    if (selectedIds.length === 0) {
      notify("Required", "Please add at least one member.");
      return;
    }
    setCreatingGroup(true);
    try {
      const res = await fetch(`${API_BASE_URL}/channels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: currentEmpId,
          name: newChannelName.trim(),
          memberIds: selectedIds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.channel?.id) {
        await loadChannels();
        handleSelectChannel(data.channel.id);
        setShowNewChannelModal(false);
      } else {
        notify("Could not create group", data?.error || "Please try again.");
      }
    } catch (e) {
      notify("Error", "Could not create the group.");
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    if (!isAdmin) {
      notify("Denied", "Only Administrators can delete groups.");
      return;
    }

    const executeDelete = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/channels/${encodeURIComponent(channelId)}?empId=${empQuery}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          notify("Could not delete", await readError(res, "Failed to delete the group."));
          return;
        }
        await loadChannels();
        handleSelectChannel("general");
        setChatOpen(false);
      } catch (e) {
        notify("Error", "Failed to delete the group.");
      }
    };

    if (Platform.OS === "web") {
      if (window.confirm("Permanently delete this group and its messages?")) executeDelete();
    } else {
      Alert.alert("Delete Group", "Permanently delete this group and all its messages?", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: executeDelete },
      ]);
    }
  };

  // ----------------------------- group members panel -----------------------------
  const canManageMembers = isAdmin && chatType === "groups" && currentChannel?.type === "CUSTOM";

  const openMembers = () => {
    setMemberFilter("");
    setPickedMember(null);
    setAddMode(false);
    setAddIds([]);
    setAddSearch("");
    setShowMemberList(true);
    loadRoomMembers(activeConversation);
  };

  // you first, then by name; search by name, ID, designation or department
  const membersShown = useMemo(() => {
    const t = memberFilter.trim().toLowerCase();
    return roomMembers
      .filter((p) =>
        !t ||
        `${p.name} ${p.empId} ${p.designation || ""} ${p.department || ""}`.toLowerCase().includes(t))
      .sort((a, b) =>
        a.empId === currentEmpId ? -1 : b.empId === currentEmpId ? 1 : (a.name || "").localeCompare(b.name || ""));
  }, [roomMembers, memberFilter, currentEmpId]);

  // people who can be added: active employees not in the group yet
  const addCandidates = useMemo(() => {
    const inGroup = new Set(roomMembers.map((m) => m.empId));
    const t = addSearch.trim().toLowerCase();
    return directory
      .filter((p) => !inGroup.has(p.empId))
      .filter((p) => !t || `${p.name} ${p.empId} ${p.department || ""}`.toLowerCase().includes(t))
      .slice(0, 80);
  }, [directory, roomMembers, addSearch]);

  const memberMessage = (p: Person) => {
    setShowMemberList(false);
    handleSelectDirectUser({ empId: p.empId, name: p.name, department: p.department });
  };

  const memberTag = (p: Person) => {
    setShowMemberList(false);
    setInputText((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${p.name} `);
  };

  const saveAddMembers = async () => {
    if (addIds.length === 0) return notify("Choose people", "Tick at least one employee to add.");
    setMemberBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/channels/${encodeURIComponent(activeConversation)}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId: currentEmpId, memberIds: addIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        notify("Could not add", data?.error || "Please try again.");
        return;
      }
      setAddMode(false);
      setAddIds([]);
      setAddSearch("");
      await loadRoomMembers(activeConversation);
      loadChannels();
      notify("Added", data.message || "Members added.");
    } catch {
      notify("Error", "Could not add the members.");
    } finally {
      setMemberBusy(false);
    }
  };

  const removeMember = (p: Person) => {
    const self = p.empId === currentEmpId;
    const run = async () => {
      setMemberBusy(true);
      try {
        const res = await fetch(
          `${API_BASE_URL}/channels/${encodeURIComponent(activeConversation)}/members?empId=${empQuery}&memberId=${encodeURIComponent(p.empId)}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          notify("Could not remove", await readError(res, "Please try again."));
          return;
        }
        setPickedMember(null);
        if (self) {
          // you left the group: it disappears from your list
          setShowMemberList(false);
          await loadChannels();
          closeChat();
          return;
        }
        await loadRoomMembers(activeConversation);
        loadChannels();
      } catch {
        notify("Error", "Could not remove the member.");
      } finally {
        setMemberBusy(false);
      }
    };
    const msg = self
      ? "Remove yourself from this group? You will no longer see it or its messages."
      : `Remove ${p.name} (${p.empId}) from this group? They will no longer see it or its messages.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) run();
    } else {
      Alert.alert("Remove member", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: run },
      ]);
    }
  };

  // ----------------------------- announcements -----------------------------
  // Teams an admin can send to: department groups and private groups (not "General" - that is "Everyone")
  const teamChoices = channels.filter((c) => c.type !== "GENERAL");
  const toggleTeam = (id: string) =>
    setAnnTeamIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // typing @ in the notice text opens the people list (everyone, not only one group)
  const handleAnnContentChange = (text: string) => {
    setNewContent(text);
    const m = text.match(/(?:^|\s)@([^\s@]*)$/);
    setAnnMentionQuery(m ? m[1].toLowerCase() : null);
  };
  const pickAnnMention = (p: Person) => {
    setNewContent((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${p.name} `));
    setAnnTagged((prev) => (prev.some((x) => x.empId === p.empId) ? prev : [...prev, p]));
    setAnnMentionQuery(null);
  };
  const annMentionList =
    annMentionQuery === null
      ? []
      : directory
          .filter((p) => p.empId !== currentEmpId)
          .filter((p) => p.name.toLowerCase().includes(annMentionQuery) || p.empId.toLowerCase().includes(annMentionQuery))
          .slice(0, 6);

  const broadcastLabel = () => {
    const tags = annTagged.filter((p) => newContent.includes(`@${p.name}`)).length;
    if (annTeamIds.length === 0 && tags === 0) return "Broadcast to All Employees";
    const parts: string[] = [];
    if (annTeamIds.length) parts.push(`${annTeamIds.length} team${annTeamIds.length === 1 ? "" : "s"}`);
    if (tags) parts.push(`${tags} tagged`);
    return `Send to ${parts.join(" + ")}`;
  };

  // notice text with @Name highlighted
  const renderAnnouncementText = (text: string) => {
    const base = { fontSize: 13.5, fontWeight: "500" as const, color: bt.muted, lineHeight: 20, marginBottom: 12 };
    if (!mentionRegex || !text.includes("@")) return <Text style={base}>{text}</Text>;
    const parts = text.split(mentionRegex);
    return (
      <Text style={base}>
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <Text key={i} style={{ fontWeight: "900", color: bt.primary }}>{part}</Text>
          ) : (
            part
          )
        )}
      </Text>
    );
  };

  // Admin: pick images / documents for the notice (up to 5, 10 MB each). The server checks them again.
  const pickAnnFiles = async () => {
    if (annFiles.length >= MAX_ANN_FILES) {
      notify("Limit reached", `You can attach up to ${MAX_ANN_FILES} files.`);
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "*/*", multiple: true, copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.length) return;
      const next = [...annFiles];
      const refused: string[] = [];
      for (const a of result.assets) {
        const name = a.name || "file";
        const size = Number(a.size || (a as any).file?.size || 0);
        if (!ANN_FILE_EXTS.includes(extOfName(name))) { refused.push(`${name} (type not allowed)`); continue; }
        if (size > MAX_ANN_FILE_MB * 1024 * 1024) { refused.push(`${name} (over ${MAX_ANN_FILE_MB} MB)`); continue; }
        if (next.length >= MAX_ANN_FILES) { refused.push(`${name} (only ${MAX_ANN_FILES} files)`); continue; }
        if (next.some((f) => f.name === name && f.size === size)) continue;
        next.push({ name, size, mimeType: a.mimeType || "application/octet-stream", uri: a.uri, file: (a as any).file });
      }
      setAnnFiles(next);
      if (refused.length) {
        notify("Some files were not added",
          refused.join("\n") + "\n\nAllowed: images (JPG, PNG, WEBP, GIF, HEIC) and PDF, Word, Excel, PowerPoint, TXT.");
      }
    } catch (e) {
      notify("Error", "Could not open the file picker.");
    }
  };

  const handleCreateAnnouncement = async () => {
    if (!newTitle.trim() || !newContent.trim()) {
      notify("Incomplete Form", "Please enter both title and description.");
      return;
    }
    if (postingNotice) return;

    setPostingNotice(true);
    try {
      const categoryPayload = newPriority === "Urgent" ? "URGENT" : newPriority === "High" ? "POLICY" : "GENERAL";
      // only people whose @Name is still in the text
      const mentions = annTagged.filter((p) => newContent.includes(`@${p.name}`)).map((p) => p.empId);
      let res: Response;
      if (annFiles.length > 0) {
        // with files: one multipart request; if a file fails nothing is posted
        const form = new FormData();
        form.append("empId", currentEmpId);
        form.append("title", newTitle.trim());
        form.append("content", newContent.trim());
        form.append("category", categoryPayload);
        form.append("isPinned", String(newPriority === "Urgent"));
        form.append("targetChannels", JSON.stringify(annTeamIds));
        form.append("mentions", JSON.stringify(mentions));
        for (const f of annFiles) {
          if (Platform.OS === "web" && f.file) form.append("files", f.file, f.name);
          else form.append("files", nativeFilePart(f.uri, f.name, f.mimeType));
        }
        res = await fetch(`${API_BASE_URL}/announcements/with-files`, {
          method: "POST",
          headers: { Accept: "application/json" },
          body: form,
        });
      } else {
        res = await fetch(`${API_BASE_URL}/announcements`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            empId: currentEmpId,
            title: newTitle.trim(),
            content: newContent.trim(),
            category: categoryPayload,
            isPinned: newPriority === "Urgent",
            targetChannels: annTeamIds,
            mentions,
          }),
        });
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) {
        setNewTitle("");
        setNewContent("");
        setNewPriority("Normal");
        setAnnTeamIds([]);
        setAnnTagged([]);
        setAnnMentionQuery(null);
        setAnnFiles([]);
        setShowNewAnnouncementModal(false);
        fetchAnnouncementsFromDb();
      } else {
        notify("Could not post", data?.error || (res.status === 404 ? "Please update the server to send files." : "Please try again."));
      }
    } catch (e) {
      notify("Error", "Failed to broadcast notice.");
    } finally {
      setPostingNotice(false);
    }
  };

  // Announcement file: full link with who is opening it (+ login token for <Image>, browser and downloads)
  const annFileLink = (att: AnnAttachment, download = false) =>
    withAuthToken(`${BASE_HOST}${att.url}?empId=${encodeURIComponent(currentEmpId)}${download ? "&download=true" : ""}`);

  const openAnnFile = async (att: AnnAttachment) => {
    const url = annFileLink(att);
    if (Platform.OS === "web") window.open(url, "_blank");
    else await Linking.openURL(url);
  };

  const downloadAnnFile = async (att: AnnAttachment) => {
    const url = annFileLink(att, true);
    if (Platform.OS === "web") {
      // the server answers with "save as" (attachment); a new tab keeps the app open
      window.open(url, "_blank");
      return;
    }
    try {
      // token in the link (not a header): the server redirects to S3, which must not get our login header
      const safe = att.name.replace(/[^a-zA-Z0-9._-]+/g, "_");
      const out = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${Date.now()}_${safe}`);
      if (out.status !== 200) throw new Error(`HTTP ${out.status}`);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(out.uri, { mimeType: att.type || undefined, dialogTitle: att.name });
      } else {
        notify("Downloaded", `Saved: ${att.name}`);
      }
    } catch (e) {
      notify("Download failed", "Could not download the file. Please try again.");
    }
  };

  const handleDeleteAnnouncement = (item: Announcement) => {
    const run = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/announcements/${item.id}?empId=${empQuery}`, { method: "DELETE" });
        if (!res.ok) {
          notify("Could not delete", await readError(res, "Please try again."));
          return;
        }
        fetchAnnouncementsFromDb();
      } catch {
        notify("Error", "Could not delete the notice.");
      }
    };
    const msg = `Delete "${item.title}"${item.attachments?.length ? ` and its ${item.attachments.length} file(s)` : ""}? This cannot be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) run();
    } else {
      Alert.alert("Delete notice", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: run },
      ]);
    }
  };

  const handleDownloadAttachment = async (rawUrl?: string) => {
    if (!rawUrl) {
      notify("File Unavailable", "This document does not have a valid cloud URL.");
      return;
    }
    const url = withAuthToken(rawUrl); // only adds the token for our own server
    if (Platform.OS === "web") {
      window.open(url, "_blank");
    } else {
      const supported = await Linking.canOpenURL(url);
      if (supported) await Linking.openURL(url);
    }
  };

  // ----------------------------- small renderers -----------------------------
  const channelSubtitle = (c: Channel | null, count: number) => {
    if (!c) return `${count} members`;
    const kind = c.type === "GENERAL" ? "All employees" : c.type === "DEPARTMENT" ? "Department group" : "Private group";
    return `${kind} • ${count} member${count === 1 ? "" : "s"}`;
  };

  const renderMessageText = (text: string, isSelf: boolean) => {
    const base = { fontSize: 14, lineHeight: 20, fontWeight: "500" as const, color: isSelf ? "#FFFFFF" : bt.dark };
    if (!mentionRegex || !text.includes("@"))
      return (
        <Text style={base} selectable={Platform.OS === "web"}>
          {text}
        </Text>
      );
    const parts = text.split(mentionRegex); // odd positions are the @Name pieces
    return (
      <Text style={base} selectable={Platform.OS === "web"}>
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <Text key={i} style={isSelf ? { fontWeight: "900", textDecorationLine: "underline", color: "#FFFFFF" } : { fontWeight: "900", color: bt.primary }}>
              {part}
            </Text>
          ) : (
            part
          )
        )}
      </Text>
    );
  };

  const initial = (name?: string) => (name || "?").trim().charAt(0).toUpperCase();

  // ----------------------------- theme -----------------------------
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassHover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const RED = "#E11D48";
  const GREEN = "#16A34A";
  const AMBER = "#B45309";
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const };
  const noOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;
  const overlay = alpha(bt.heroDeep, 0.5);

  const glyph = (type: string | undefined, size: number, color: string) =>
    type === "GENERAL" ? <Globe size={size} color={color} /> : type === "DEPARTMENT" ? <Building2 size={size} color={color} /> : <Lock size={size} color={color} />;
  const groupTone = (type?: string) => (type === "GENERAL" ? bt.primary : type === "DEPARTMENT" ? "#0E9F6E" : "#7C3AED");

  const unreadBadge = (n: number) =>
    n > 0 ? (
      <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: GREEN, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 11, fontWeight: "900", color: "#FFFFFF" }}>{n > 99 ? "99+" : n}</Text>
      </View>
    ) : null;

  const searchBox = (value: string, onChange: (t: string) => void, placeholder: string, autoFocus = false) => (
    <View style={{ height: 44, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 8 }}>
      <Search size={15} color={bt.muted} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={bt.low} autoFocus={autoFocus}
        autoCapitalize="none" autoCorrect={false} autoComplete="off"
        style={[{ flex: 1, height: 42, fontSize: 13.5, color: bt.dark }, inputFont, noOutline]} />
      {!!value && (
        <Pressable onPress={() => onChange("")} accessibilityRole="button" accessibilityLabel="Clear search"
          style={{ width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: bt.border }}>
          <X size={12} color={bt.muted} />
        </Pressable>
      )}
    </View>
  );

  const fieldStyle = [{ borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 14, color: bt.dark }, inputFont, noOutline];
  const smallLabel = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7 };

  const chip = (label: string, on: boolean, onPress: () => void, key?: string) => (
    <Pressable key={key || label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={(st: any) => ({ height: 34, paddingHorizontal: 13, borderRadius: 11, justifyContent: "center", borderWidth: 1,
        borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : st.hovered ? bt.canvas : bt.card })}>
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: on ? "#FFFFFF" : bt.dark }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  const primaryBtn = (label: string, onPress: () => void, opts: { icon?: React.ReactNode; disabled?: boolean; busy?: boolean; flex?: number; color?: string } = {}) => (
    <Pressable onPress={onPress} disabled={opts.disabled || opts.busy} accessibilityRole="button" accessibilityLabel={label}
      style={(st: any) => [{ flex: opts.flex, height: 48, borderRadius: 14, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        backgroundColor: opts.disabled ? alpha(opts.color || bt.primary, 0.35) : st.hovered ? bt.primaryDark : opts.color || bt.primary, opacity: opts.busy ? 0.7 : 1 },
        !opts.disabled ? fin.primaryGlow : null]}>
      {opts.icon}
      <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
  const ghostBtn = (label: string, onPress: () => void, flex?: number) => (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={(st: any) => ({ flex, height: 48, borderRadius: 14, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border, backgroundColor: st.hovered ? bt.canvas : bt.card })}>
      <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{label}</Text>
    </Pressable>
  );
  const closeBtn = (onPress: () => void, icon: "x" | "back" = "x") => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={icon === "x" ? "Close" : "Back"}
      style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.border : bt.canvas })}>
      {icon === "x" ? <X size={17} color={bt.muted} /> : <ChevronLeft size={18} color={bt.muted} />}
    </Pressable>
  );
  const sheetHead = (Icon: any, color: string, title: string, sub: string, right: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(color, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={20} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{title}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{sub}</Text>
      </View>
      {right}
    </View>
  );
  const checkBox = (on: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: "center", justifyContent: "center", borderColor: on ? bt.primary : bt.low, backgroundColor: on ? bt.primary : bt.card }}>
      {on && <Check size={13} color="#FFFFFF" />}
    </View>
  );
  const personAvatar = (name: string | undefined, size = 40, self = false) => (
    <View style={{ width: size, height: size, borderRadius: size * 0.34, backgroundColor: self ? bt.primary : alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: size * 0.4, fontWeight: "900", color: self ? "#FFFFFF" : bt.primary }}>{initial(name)}</Text>
    </View>
  );

  // ----------------------------- no login -----------------------------
  if (!currentEmpId) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center", padding: 32 }}>
        <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
          <MessageSquare size={28} color={bt.low} />
        </View>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark, marginTop: 14, textAlign: "center" }}>Please sign in again</Text>
        <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>Your employee ID is missing, so chat cannot open.</Text>
      </View>
    );
  }

  // ----------------------------- render -----------------------------
  const memberCount = currentChannel?.memberCount ?? roomMembers.length;

  const memberSearchLower = memberSearch.trim().toLowerCase();
  const pickList = otherDirectory.filter(
    (p) =>
      !memberSearchLower ||
      p.name.toLowerCase().includes(memberSearchLower) ||
      p.empId.toLowerCase().includes(memberSearchLower) ||
      (p.department || "").toLowerCase().includes(memberSearchLower)
  );

  const dmSearchLower = dmSearch.trim().toLowerCase();
  const dmList = otherDirectory.filter(
    (p) =>
      !dmSearchLower ||
      p.name.toLowerCase().includes(dmSearchLower) ||
      p.empId.toLowerCase().includes(dmSearchLower) ||
      (p.department || "").toLowerCase().includes(dmSearchLower)
  );

  const listLower = listQuery.trim().toLowerCase();
  const channelsShown = channels.filter((c) => !listLower || c.name.toLowerCase().includes(listLower));
  const dmShown = dmPartners.filter(
    ({ person }) =>
      !listLower ||
      person.name.toLowerCase().includes(listLower) ||
      person.empId.toLowerCase().includes(listLower) ||
      (person.department || "").toLowerCase().includes(listLower)
  );
  const totalUnread = Object.values(unreadRooms || {}).reduce((a: number, n: any) => a + (Number(n) || 0), 0);

  const leavePage = () => {
    if (activeTab === "channels" && chatOpen && !wide) { closeChat(); return; }
    navigation.canGoBack?.() ? navigation.goBack() : navigation.navigate("Home");
  };

  // ============================== HERO ==============================
  const modeSwitch = (
    <View style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4, alignSelf: wide ? "auto" : "stretch" }, glass]}>
      {([
        ["channels", "Chats", MessageSquare, totalUnread],
        ["announcements", "Notices", Megaphone, announcements.length],
      ] as ["channels" | "announcements", string, any, number][]).map(([k, l, Icon, n]) => {
        const on = activeTab === k;
        return (
          <Pressable key={k} onPress={() => setActiveTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flexGrow: wide ? 0 : 1, flexBasis: wide ? "auto" : 0, height: 40, paddingHorizontal: 16, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Icon size={15} color={on ? bt.primary : "rgba(255,255,255,0.85)"} />
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "rgba(255,255,255,0.92)" }} numberOfLines={1}>{l}</Text>
            {n > 0 ? (
              <View style={{ minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 7, alignItems: "center", justifyContent: "center",
                backgroundColor: k === "channels" ? GREEN : on ? alpha(bt.primary, 0.12) : "rgba(255,255,255,0.16)" }}>
                <Text style={{ fontSize: 11, fontWeight: "900", color: k === "channels" ? "#FFFFFF" : on ? bt.primary : "#FFFFFF" }}>{n > 99 ? "99+" : n}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
  const postNoticeBtn = isAdmin && activeTab === "announcements" ? (
    <Pressable onPress={() => setShowNewAnnouncementModal(true)} accessibilityRole="button" accessibilityLabel="Post notice"
      style={(st: any) => [{ height: wide ? 48 : 44, paddingHorizontal: 16, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: st.hovered ? alpha(bt.accent, 0.9) : bt.accent }]}>
      <PlusCircle size={16} color="#FFFFFF" />
      <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Post notice</Text>
    </Pressable>
  ) : null;
  const backBtn = (
    <Pressable onPress={leavePage} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, glassHover(st)]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const meChip = (
    <View style={[{ height: wide ? 48 : 44, paddingLeft: 6, paddingRight: 14, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 9 }, glass]}>
      <View style={{ width: wide ? 34 : 30, height: wide ? 34 : 30, borderRadius: 10, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.primary }}>{initial(myName || currentEmpId)}</Text>
      </View>
      <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF", maxWidth: wide ? 160 : 110 }} numberOfLines={1}>{myName || currentEmpId}</Text>
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Workplace chat</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        {wide ? "Groups, people and company notices" : "Groups, people and notices"}
      </Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 24, paddingBottom: 80, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 66, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {modeSwitch}
          {postNoticeBtn}
          {meChip}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {postNoticeBtn || meChip}
          </View>
          <View style={{ marginTop: 14 }}>{heroTitle}</View>
          <View style={{ marginTop: 14 }}>{modeSwitch}</View>
        </>
      )}
    </LinearGradient>
  );

  // ============================== CHAT LIST ==============================
  const listRow = (opts: { key: string; active: boolean; unread: number; onPress: () => void; avatar: React.ReactNode; title: string; sub: string; subStrong?: boolean }) => (
    <Pressable key={opts.key} onPress={opts.onPress} accessibilityRole="button" accessibilityLabel={`Open ${opts.title}`}
      style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, marginHorizontal: 8, borderRadius: 16,
        backgroundColor: opts.active ? alpha(bt.primary, 0.08) : st.hovered || st.pressed ? bt.canvas : "transparent" })}>
      {opts.avatar}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: opts.unread > 0 ? "900" : "800", color: opts.active ? bt.primary : bt.dark }} numberOfLines={1}>{opts.title}</Text>
        <Text style={{ fontSize: 12, fontWeight: opts.subStrong ? "800" : "600", color: opts.subStrong ? bt.dark : bt.muted, marginTop: 1 }} numberOfLines={1}>{opts.sub}</Text>
      </View>
      {unreadBadge(opts.unread)}
    </Pressable>
  );
  const sectionLabel = (text: string, count: number) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, letterSpacing: 0.8, textTransform: "uppercase" }}>{text}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: bt.line }} />
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.low }}>{count}</Text>
    </View>
  );
  const listPane = (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>Chats</Text>
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
              {channels.length} group{channels.length === 1 ? "" : "s"} · {dmPartners.length} people
            </Text>
          </View>
          <Pressable onPress={() => setShowDmModal(true)} accessibilityRole="button" accessibilityLabel="New chat"
            style={(st: any) => ({ height: 38, paddingHorizontal: 13, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 6,
              backgroundColor: st.hovered ? bt.primaryDark : bt.primary })}>
            <Pencil size={14} color="#FFFFFF" />
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: "#FFFFFF" }}>New chat</Text>
          </Pressable>
          {isAdmin && (
            <Pressable onPress={openCreateGroup} accessibilityRole="button" accessibilityLabel="Create group"
              style={(st: any) => ({ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1,
                borderColor: alpha(bt.primary, 0.3), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : bt.card })}>
              <Users size={16} color={bt.primary} />
            </Pressable>
          )}
        </View>
        {searchBox(listQuery, setListQuery, "Search chats")}
      </View>
      <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={wide} keyboardShouldPersistTaps="handled">
        {sectionLabel("Groups", channelsShown.length)}
        {channelsShown.map((ch) => {
          const tone = groupTone(ch.type);
          return listRow({
            key: ch.id,
            active: wide && chatOpen && chatType === "groups" && activeConversation === ch.id,
            unread: unreadRooms[ch.id] || 0,
            onPress: () => handleSelectChannel(ch.id),
            avatar: (
              <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: alpha(tone, 0.1), alignItems: "center", justifyContent: "center" }}>
                {glyph(ch.type, 19, tone)}
              </View>
            ),
            title: ch.name,
            sub: channelSubtitle(ch, ch.memberCount),
          });
        })}
        {channelsLoaded && channelsShown.length === 0 && (
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, paddingHorizontal: 20, paddingVertical: 8 }}>{listLower ? "No group matches." : "No groups yet"}</Text>
        )}

        {sectionLabel("People", dmShown.length)}
        {dmShown.map(({ person, last }) => {
          const room = dmRoomId(currentEmpId, person.empId);
          const unread = unreadRooms[room] || 0;
          return listRow({
            key: person.empId,
            active: wide && chatOpen && chatType === "direct" && activeConversation === room,
            unread,
            onPress: () => handleSelectDirectUser(person),
            avatar: personAvatar(person.name, 44),
            title: person.name,
            sub: last || person.department || person.empId,
            subStrong: unread > 0,
          });
        })}
        {dmShown.length === 0 && (
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, paddingHorizontal: 20, paddingVertical: 8, lineHeight: 18 }}>
            {listLower ? "No person matches." : "No personal chats yet. Tap New chat to start one."}
          </Text>
        )}
      </ScrollView>
    </View>
  );

  // ============================== OPEN CHAT ==============================
  const chatTitle = chatType === "direct" ? activeDirectUser?.name || "" : currentChannel?.name || "Loading...";
  const chatSub = chatType === "direct"
    ? `${activeDirectUser?.department || "Employee"} • ${activeDirectUser?.empId || ""}`
    : channelSubtitle(currentChannel, memberCount);
  const chatAvatar = (onDark: boolean) =>
    chatType === "direct" ? (
      <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: onDark ? "#FFFFFF" : alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.primary }}>{initial(activeDirectUser?.name)}</Text>
      </View>
    ) : (
      <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: onDark ? "#FFFFFF" : alpha(groupTone(currentChannel?.type), 0.1), alignItems: "center", justifyContent: "center" }}>
        {glyph(currentChannel?.type, 18, groupTone(currentChannel?.type))}
      </View>
    );
  const headBtn = (onDark: boolean, label: string, icon: React.ReactNode, onPress: () => void, danger = false, showLabel = true) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={(st: any) => [{ height: 38, minWidth: 38, paddingHorizontal: showLabel ? 12 : 0, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
        onDark
          ? [glass, glassHover(st)]
          : { borderWidth: 1, borderColor: danger ? alpha(RED, 0.25) : bt.border, backgroundColor: danger ? alpha(RED, st.hovered ? 0.12 : 0.06) : st.hovered ? bt.canvas : bt.card }]}>
      {icon}
      {showLabel ? <Text style={{ fontSize: 12.5, fontWeight: "900", color: onDark ? "#FFFFFF" : danger ? RED : bt.primary }}>{label}</Text> : null}
    </Pressable>
  );
  const chatHeadActions = (onDark: boolean) => (
    <>
      {isAdmin && currentChannel?.canDelete && chatType === "groups" &&
        headBtn(onDark, "Delete group", <Trash2 size={15} color={onDark ? "#FFFFFF" : RED} />, () => handleDeleteChannel(currentChannel.id), true, false)}
      {chatType === "groups" && headBtn(onDark, "Members", <Users size={15} color={onDark ? "#FFFFFF" : bt.primary} />, openMembers, false, wide)}
    </>
  );
  const chatHeader = wide ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: bt.line, backgroundColor: bt.card }}>
      {chatAvatar(false)}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{chatTitle}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{chatSub}</Text>
      </View>
      {chatHeadActions(false)}
      {headBtn(false, "Close chat", <X size={16} color={bt.muted} />, closeChat, false, false)}
    </View>
  ) : (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Pressable onPress={closeChat} accessibilityRole="button" accessibilityLabel="Back to chats"
          style={(st: any) => [{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" }, glass, glassHover(st)]}>
          <ChevronLeft size={20} color="#FFFFFF" />
        </Pressable>
        {chatAvatar(true)}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15.5, fontWeight: "900", color: "#FFFFFF" }} numberOfLines={1}>{chatTitle}</Text>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.78)" }} numberOfLines={1}>{chatSub}</Text>
        </View>
        {chatHeadActions(true)}
      </View>
    </LinearGradient>
  );

  const canSend =
    !roomError && (inputText.trim().length > 0 || (!!pendingAttachment && !editingMsg) || (!!editingMsg && !!editingMsg.attachment));

  const stream = (
    <ScrollView
      ref={scrollViewRef}
      showsVerticalScrollIndicator={true}
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, minHeight: 0 }}
      contentContainerStyle={{ paddingHorizontal: wide ? 20 : 12, paddingTop: 12, paddingBottom: 10, flexGrow: 1 }}
      onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
      // the keyboard opening shrinks the list: keep the latest messages in view above the composer
      onLayout={() => scrollViewRef.current?.scrollToEnd({ animated: false })}
    >
      {roomError ? (
        <View style={{ flex: 1, paddingVertical: 56, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 56, height: 56, borderRadius: 19, backgroundColor: alpha(bt.muted, 0.1), alignItems: "center", justifyContent: "center" }}>
            <Lock size={24} color={bt.muted} />
          </View>
          <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, marginTop: 12 }}>{roomError}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 3 }}>Ask an administrator to add you.</Text>
        </View>
      ) : messages.length === 0 ? (
        <View style={{ flex: 1, paddingVertical: 56, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 60, height: 60, borderRadius: 20, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
            <MessageSquare size={26} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginTop: 12 }}>Start the conversation</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 3 }}>
            {chatType === "groups" ? "Type @ to tag a teammate." : "Only you two can see this chat."}
          </Text>
        </View>
      ) : (
        messages.map((m, idx) => {
          const prev = messages[idx - 1];
          const showDay =
            !!m.sentAtMs &&
            (!prev?.sentAtMs || new Date(prev.sentAtMs).toDateString() !== new Date(m.sentAtMs).toDateString());
          const deleted = !!m.deletedAt;
          const mentionsMe = !deleted && !m.isSelf && !!myName && m.text.includes(`@${myName}`);
          const timeText = m.sentAtMs
            ? new Date(m.sentAtMs).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
            : m.timestamp;
          const beingEdited = editingMsg?.id === m.id;
          // same sender as the message before (same day): no repeated name / avatar, tighter gap
          const grouped = !showDay && !!prev && prev.senderId === m.senderId && !prev.deletedAt === !m.deletedAt;
          const showHoverBtn = Platform.OS === "web" && hoverMsgId === m.id && !deleted;
          const hoverBtn = (
            <Pressable onPress={() => setMenuMsg(m)} accessibilityRole="button" accessibilityLabel="Message options"
              style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: bt.card, borderWidth: 1, borderColor: bt.border, alignItems: "center", justifyContent: "center", marginHorizontal: 6 }}>
              <ChevronDown size={15} color={bt.primary} />
            </Pressable>
          );
          const webHover =
            Platform.OS === "web"
              ? ({
                  onMouseEnter: () => setHoverMsgId(m.id),
                  onMouseLeave: () => setHoverMsgId((h) => (h === m.id ? null : h)),
                } as any)
              : {};
          const showAvatar = !m.isSelf && chatType === "groups";
          const bubbleBg = deleted ? alpha(bt.card, 0.7) : m.isSelf ? bt.primary : mentionsMe ? "#FFFBEB" : bt.card;
          const bubbleBorder = deleted ? bt.border : m.isSelf ? bt.primary : mentionsMe ? "#FCD34D" : alpha(bt.hero, 0.07);
          const metaColor = m.isSelf && !deleted ? "rgba(255,255,255,0.72)" : bt.low;
          return (
            <View key={m.id}>
              {showDay && (
                <View style={{ alignItems: "center", marginVertical: 12 }}>
                  <View style={{ height: 26, paddingHorizontal: 12, borderRadius: 13, justifyContent: "center", backgroundColor: bt.card, borderWidth: 1, borderColor: bt.border }}>
                    <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted }}>{dayLabel(m.sentAtMs!)}</Text>
                  </View>
                </View>
              )}
              <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: m.isSelf ? "flex-end" : "flex-start", marginTop: grouped ? 3 : 10 }} {...webHover}>
                {showAvatar ? (
                  <View style={{ width: 32, marginRight: 8 }}>{!grouped ? personAvatar(m.senderName, 32) : null}</View>
                ) : null}
                {m.isSelf && showHoverBtn ? hoverBtn : null}
                <Pressable
                  onLongPress={() => {
                    if (!deleted) {
                      Keyboard.dismiss();
                      setMenuMsg(m);
                    }
                  }}
                  delayLongPress={300}
                  style={[{
                    maxWidth: wide ? "68%" : "80%",
                    paddingHorizontal: 13, paddingTop: 8, paddingBottom: 6,
                    borderRadius: 18, borderWidth: 1, borderStyle: deleted ? "dashed" : "solid",
                    backgroundColor: bubbleBg, borderColor: bubbleBorder, opacity: beingEdited ? 0.6 : 1,
                  },
                  m.isSelf ? { borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 },
                  !deleted && m.isSelf ? fin.primaryGlow : null]}
                >
                  {!m.isSelf && chatType === "groups" && !grouped && (
                    <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary, marginBottom: 2 }}>{m.senderName}</Text>
                  )}

                  {deleted ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Ban size={13} color={bt.low} />
                      <Text style={{ fontSize: 13, fontStyle: "italic", fontWeight: "600", color: bt.low }}>
                        {m.isSelf ? "You deleted this message" : "This message was deleted"}
                      </Text>
                    </View>
                  ) : (
                    <>
                      {mentionsMe && (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3, marginBottom: 2 }}>
                          <AtSign size={11} color={AMBER} />
                          <Text style={{ fontSize: 10.5, fontWeight: "900", color: AMBER }}>Mentioned you</Text>
                        </View>
                      )}

                      {m.text ? renderMessageText(m.text, m.isSelf) : null}

                      {m.attachment && (
                        <Pressable
                          onPress={() => handleDownloadAttachment(m.attachment?.url)}
                          onLongPress={() => setMenuMsg(m)}
                          style={(st: any) => ({ marginTop: m.text ? 8 : 2, minWidth: 200, flexDirection: "row", alignItems: "center", gap: 10, padding: 9, borderRadius: 13,
                            backgroundColor: m.isSelf ? "rgba(255,255,255,0.14)" : st.hovered ? alpha(bt.primary, 0.08) : bt.canvas,
                            borderWidth: 1, borderColor: m.isSelf ? "rgba(255,255,255,0.22)" : bt.border })}
                        >
                          <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: m.isSelf ? "rgba(255,255,255,0.18)" : alpha(bt.primary, 0.1) }}>
                            <FileText size={16} color={m.isSelf ? "#FFFFFF" : bt.primary} />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: "900", color: m.isSelf ? "#FFFFFF" : bt.dark }} numberOfLines={1}>{m.attachment.name}</Text>
                            <Text style={{ fontSize: 11, fontWeight: "700", color: m.isSelf ? "rgba(255,255,255,0.75)" : bt.muted }}>{m.attachment.sizeMb} MB · Tap to open</Text>
                          </View>
                          <Download size={15} color={m.isSelf ? "#FFFFFF" : bt.primary} />
                        </Pressable>
                      )}
                    </>
                  )}

                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 3 }}>
                    {m.editedAt && !deleted ? <Text style={{ fontSize: 10.5, fontStyle: "italic", fontWeight: "700", color: metaColor }}>edited</Text> : null}
                    <Text style={{ fontSize: 10.5, fontWeight: "700", color: metaColor }}>{timeText}</Text>
                    {m.isSelf && !deleted && <CheckCheck size={13} color="rgba(255,255,255,0.8)" />}
                  </View>
                </Pressable>
                {!m.isSelf && showHoverBtn ? hoverBtn : null}
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );

  const composerArea = (
    <View style={{ paddingHorizontal: wide ? 16 : 10, paddingTop: 8, paddingBottom: wide ? 14 : 6, gap: 8, backgroundColor: wide ? bt.card : "transparent", borderTopWidth: wide ? 1 : 0, borderTopColor: bt.line }}>
      {/* @tag suggestions: real members of this group */}
      {showMentionSuggestions && filteredMentions.length > 0 && (
        <View style={[{ backgroundColor: bt.card, borderRadius: 16, borderWidth: 1, borderColor: bt.border, padding: 6, maxHeight: 190 }, fin.float]}>
          <ScrollView keyboardShouldPersistTaps="handled">
            {filteredMentions.map((member) => (
              <Pressable key={member.empId} onPress={() => handleSelectMention(member)} accessibilityRole="button"
                style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 11, backgroundColor: st.hovered || st.pressed ? bt.canvas : "transparent" })}>
                {personAvatar(member.name, 30)}
                <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>@{member.name}</Text>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{member.department || member.empId}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {pendingAttachment && !editingMsg && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 14, backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.primary, 0.3) }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
            <FileText size={15} color={bt.primary} />
          </View>
          <Text style={{ flex: 1, fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>
            {pendingAttachment.name} ({pendingAttachment.sizeMb} MB)
          </Text>
          <Pressable onPress={() => setPendingAttachment(null)} accessibilityRole="button" accessibilityLabel="Remove file"
            style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: alpha(RED, 0.08) }}>
            <X size={15} color={RED} />
          </Pressable>
        </View>
      )}

      {/* Editing one of my messages */}
      {editingMsg && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 12, paddingRight: 4, paddingVertical: 7, borderRadius: 14, backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.primary, 0.3) }}>
          <View style={{ width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: bt.primary }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Pencil size={12} color={bt.primary} />
              <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary }}>Edit message</Text>
            </View>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
              {editingMsg.text.replace(/\n/g, " ") || editingMsg.attachment?.name}
            </Text>
          </View>
          <Pressable onPress={cancelEdit} accessibilityRole="button" accessibilityLabel="Stop editing"
            style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" }}>
            <X size={16} color={bt.muted} />
          </Pressable>
        </View>
      )}

      {/* Composer */}
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
        <View style={[{ flex: 1, flexDirection: "row", alignItems: "flex-end", backgroundColor: wide ? bt.canvas : bt.card, borderWidth: 1,
          borderColor: editingMsg ? bt.primary : bt.border, borderRadius: 24, paddingLeft: 4, paddingRight: 8 }, !wide ? fin.card : null]}>
          {!editingMsg && (
            <Pressable onPress={handlePickDeviceDocument} disabled={!!roomError} accessibilityRole="button" accessibilityLabel="Attach a file"
              style={(st: any) => ({ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", marginBottom: 2,
                backgroundColor: pendingAttachment ? alpha(bt.primary, 0.1) : st.hovered ? alpha(bt.primary, 0.06) : "transparent" })}>
              <Paperclip size={18} color={roomError ? bt.low : bt.primary} />
            </Pressable>
          )}

          <TextInput
            ref={inputRef}
            value={inputText}
            onChangeText={handleInputChange}
            editable={!roomError}
            placeholder={
              roomError
                ? "You cannot write here"
                : editingMsg
                ? "Edit your message"
                : `Message ${chatType === "direct" ? activeDirectUser?.name?.split(" ")[0] || "" : currentChannel?.name || ""}`
            }
            placeholderTextColor={bt.low}
            multiline
            maxLength={2000}
            style={[{
              flex: 1,
              color: bt.dark,
              paddingHorizontal: 8,
              fontSize: 14,
              lineHeight: 20,
              paddingTop: 11,
              paddingBottom: 11,
              minHeight: COMPOSER_MIN_H,
              maxHeight: COMPOSER_MAX_H,
              textAlignVertical: "top",
              ...(Platform.OS === "web"
                ? ({
                    height: inputHeight,
                    resize: "none",
                    outlineStyle: "none",
                    overflowY: inputHeight >= COMPOSER_MAX_H ? "auto" : "hidden",
                  } as any)
                : {}),
            }, inputFont]}
            // website: Enter sends, Shift+Enter makes a new line, Esc stops an edit.
            // On a phone the Enter key makes a new line and the send button sends.
            onKeyPress={(e: any) => {
              if (Platform.OS !== "web") return;
              if (e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) {
                e.preventDefault?.();
                handleSendMessage();
              } else if (e.nativeEvent.key === "Escape" && editingMsg) {
                e.preventDefault?.();
                cancelEdit();
              }
            }}
          />
        </View>

        <Pressable onPress={handleSendMessage} disabled={!canSend} accessibilityRole="button" accessibilityLabel={editingMsg ? "Save edit" : "Send"}
          style={(st: any) => [{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center",
            backgroundColor: canSend ? (st.hovered ? bt.primaryDark : bt.primary) : alpha(bt.muted, 0.18) }, canSend ? fin.primaryGlow : null]}>
          {editingMsg ? (
            <Check size={19} color={canSend ? "#FFFFFF" : bt.low} />
          ) : (
            <Send size={18} color={canSend ? "#FFFFFF" : bt.low} style={{ marginLeft: -2 }} />
          )}
        </Pressable>
      </View>
      {wide && !roomError ? (
        <Text style={{ fontSize: 11, fontWeight: "600", color: bt.low, paddingLeft: 6 }}>Enter to send · Shift + Enter for a new line{chatType === "groups" ? " · @ to tag" : ""}</Text>
      ) : null}
    </View>
  );

  const chatPane = (
    <View
      // phone: kbLift = the part of this area the keyboard covers (measured on the screen, see the
      // keyboard effect). KeyboardAvoidingView measured itself from its parent, not the screen, so it
      // left the composer hidden behind the keyboard.
      ref={chatAreaRef}
      collapsable={false}
      style={{ flex: 1, minHeight: 0, paddingBottom: kbLift, backgroundColor: wide ? alpha(bt.canvas, 0.6) : bt.canvas }}
    >
      {chatHeader}
      {stream}
      {composerArea}
    </View>
  );

  const pickChatPlaceholder = (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: alpha(bt.canvas, 0.6) }}>
      <View style={{ width: 76, height: 76, borderRadius: 26, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
        <MessageSquare size={32} color={bt.primary} />
      </View>
      <Text style={{ fontSize: 18, fontWeight: "900", color: bt.dark, marginTop: 16 }}>Pick a chat</Text>
      <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center", maxWidth: 320, lineHeight: 19 }}>
        Open a group or a person on the left, or start a new chat with anyone in the company.
      </Text>
      <View style={{ marginTop: 18 }}>
        {primaryBtn("New chat", () => setShowDmModal(true), { icon: <Pencil size={15} color="#FFFFFF" /> })}
      </View>
    </View>
  );

  // ============================== NOTICES ==============================
  const prioTone = (p?: string) => (p === "Urgent" ? RED : p === "High" ? "#D97706" : bt.primary);
  const composeNotice = showNewAnnouncementModal && isAdmin ? (
    <View style={[card, { padding: wide ? 22 : 18, gap: 14 }, wide ? null : fin.float]}>
      {sheetHead(Megaphone, bt.accent, "New notice", "Sent to the people you pick", closeBtn(() => setShowNewAnnouncementModal(false)))}

      <TextInput value={newTitle} onChangeText={setNewTitle} placeholder="Notice title" placeholderTextColor={bt.low}
        style={[fieldStyle, { height: 48 }]} />

      <View style={{ gap: 8 }}>
        <TextInput value={newContent} onChangeText={handleAnnContentChange} multiline numberOfLines={4}
          placeholder="Write the notice... (type @ to tag a person)" placeholderTextColor={bt.low}
          style={[fieldStyle, { minHeight: 110, paddingTop: 12, paddingBottom: 12, lineHeight: 20, textAlignVertical: "top" }]} />
        {/* @tag suggestions: every employee */}
        {annMentionList.length > 0 && (
          <View style={[{ backgroundColor: bt.card, borderRadius: 16, borderWidth: 1, borderColor: bt.border, padding: 6, maxHeight: 190 }, fin.float]}>
            <ScrollView keyboardShouldPersistTaps="handled">
              {annMentionList.map((p) => (
                <Pressable key={p.empId} onPress={() => pickAnnMention(p)} accessibilityRole="button"
                  style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 11, backgroundColor: st.hovered || st.pressed ? bt.canvas : "transparent" })}>
                  {personAvatar(p.name, 30)}
                  <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>@{p.name}</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{p.department || p.empId}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </View>

      {/* Send to: Everyone, or pick teams */}
      <View>
        <Text style={[smallLabel, { marginBottom: 8 }]}>Send to</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {chip("Everyone", annTeamIds.length === 0, () => setAnnTeamIds([]), "everyone")}
          {teamChoices.map((c) => chip(`${c.name} (${c.memberCount})`, annTeamIds.includes(c.id), () => toggleTeam(c.id), c.id))}
        </View>
        {annTagged.filter((p) => newContent.includes(`@${p.name}`)).length > 0 && (
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 8 }}>
            Tagged: {annTagged.filter((p) => newContent.includes(`@${p.name}`)).map((p) => `@${p.name}`).join(", ")}
            {annTeamIds.length === 0 ? " (only these people get it)" : ""}
          </Text>
        )}
      </View>

      <View>
        <Text style={[smallLabel, { marginBottom: 8 }]}>Priority</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["Normal", "High", "Urgent"] as const).map((p) => {
            const on = newPriority === p;
            const c = prioTone(p);
            return (
              <Pressable key={p} onPress={() => setNewPriority(p)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                style={(st: any) => ({ flex: 1, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, borderWidth: on ? 1.5 : 1,
                  borderColor: on ? c : bt.border, backgroundColor: on ? alpha(c, 0.08) : st.hovered ? bt.canvas : bt.card })}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />
                <Text style={{ fontSize: 13, fontWeight: "900", color: on ? c : bt.dark }}>{p}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Attachments: images and documents */}
      <View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <Text style={smallLabel}>Attachments ({annFiles.length}/{MAX_ANN_FILES})</Text>
          <Pressable onPress={pickAnnFiles} disabled={postingNotice || annFiles.length >= MAX_ANN_FILES} accessibilityRole="button" accessibilityLabel="Attach files"
            style={(st: any) => ({ height: 34, paddingHorizontal: 12, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1,
              borderColor: alpha(bt.primary, 0.35), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : bt.card, opacity: annFiles.length >= MAX_ANN_FILES ? 0.5 : 1 })}>
            <Paperclip size={14} color={bt.primary} />
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.primary }}>Attach files</Text>
          </Pressable>
        </View>
        {annFiles.map((f, i) => (
          <View key={`${f.name}-${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 13, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, marginBottom: 6 }}>
            <FileText size={15} color={bt.primary} />
            <Text style={{ flex: 1, fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{f.name}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }}>{(f.size / (1024 * 1024)).toFixed(1)} MB</Text>
            <Pressable onPress={() => setAnnFiles((p) => p.filter((_, j) => j !== i))} disabled={postingNotice} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`}
              style={{ width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: alpha(RED, 0.08) }}>
              <X size={14} color={RED} />
            </Pressable>
          </View>
        ))}
        {annFiles.length === 0 && (
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low, lineHeight: 17 }}>
            Optional · images or PDF / Word / Excel / PowerPoint / TXT · up to {MAX_ANN_FILES} files, {MAX_ANN_FILE_MB} MB each
          </Text>
        )}
      </View>

      {primaryBtn(postingNotice ? (annFiles.length ? "Uploading files..." : "Posting...") : broadcastLabel(), handleCreateAnnouncement,
        { busy: postingNotice, icon: postingNotice ? null : <Send size={16} color="#FFFFFF" /> })}
    </View>
  ) : null;

  const noticeCard = (item: Announcement) => {
    const tone = prioTone(item.priority);
    return (
      <View key={item.id} style={[card, { padding: wide ? 20 : 16, overflow: "hidden" }, item.pinned ? { borderColor: "#FCD34D" } : null]}>
        <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, backgroundColor: item.pinned ? "#F59E0B" : tone }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: alpha(tone, 0.1) }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone }} />
            <Text style={{ fontSize: 11, fontWeight: "900", color: tone, textTransform: "uppercase", letterSpacing: 0.4 }}>{item.priority}</Text>
          </View>
          {item.pinned && (
            <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#FEF3C7" }}>
              <Pin size={11} color={AMBER} />
              <Text style={{ fontSize: 11, fontWeight: "900", color: "#92400E" }}>PINNED</Text>
            </View>
          )}
          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }}>{item.date}</Text>
        </View>

        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark, marginBottom: 6 }}>{item.title}</Text>
        {renderAnnouncementText(item.content)}

        {((item.teams?.length ?? 0) > 0 || (item.tagged?.length ?? 0) > 0) && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {item.teams?.map((t) => (
              <View key={t.id} style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(bt.primary, 0.08) }}>
                <Text style={{ fontSize: 11, fontWeight: "900", color: bt.primary }}>To: {t.name}</Text>
              </View>
            ))}
            {item.tagged?.map((t) => {
              const meTag = t.empId === currentEmpId;
              return (
                <View key={t.empId} style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: meTag ? "#FEF3C7" : alpha(bt.muted, 0.1) }}>
                  <Text style={{ fontSize: 11, fontWeight: "900", color: meTag ? "#92400E" : bt.muted }}>{meTag ? "Tagged you" : `@${t.name}`}</Text>
                </View>
              );
            })}
          </View>
        )}

        {/* Attachments: images as thumbnails, documents as file chips */}
        {(item.attachments?.length ?? 0) > 0 && (
          <View style={{ marginBottom: 10, gap: 6 }}>
            {item.attachments!.some((a) => a.isImage) && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {item.attachments!.filter((a) => a.isImage).map((a) => (
                  <View key={a.id}>
                    <Pressable onPress={() => openAnnFile(a)} accessibilityRole="button" accessibilityLabel={`Open ${a.name}`}>
                      <Image source={{ uri: annFileLink(a) }} style={{ width: 128, height: 128, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.08) }} resizeMode="cover" />
                    </Pressable>
                    <Pressable onPress={() => downloadAnnFile(a)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 }}>
                      <Download size={12} color={bt.primary} />
                      <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary }}>Download</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
            {item.attachments!.filter((a) => !a.isImage).map((a) => (
              <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
                <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
                  <FileText size={16} color={bt.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{a.name}</Text>
                  {a.sizeMb != null && <Text style={{ fontSize: 11, fontWeight: "700", color: bt.muted }}>{a.sizeMb} MB</Text>}
                </View>
                <Pressable onPress={() => openAnnFile(a)} accessibilityRole="button"
                  style={(st: any) => ({ height: 32, paddingHorizontal: 11, borderRadius: 10, justifyContent: "center", borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: st.hovered ? alpha(bt.primary, 0.06) : bt.card })}>
                  <Text style={{ fontSize: 12, fontWeight: "900", color: bt.primary }}>View</Text>
                </Pressable>
                <Pressable onPress={() => downloadAnnFile(a)} accessibilityRole="button" accessibilityLabel={`Download ${a.name}`}
                  style={(st: any) => ({ height: 32, paddingHorizontal: wide ? 11 : 9, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: st.hovered ? bt.primaryDark : bt.primary })}>
                  <Download size={13} color="#FFFFFF" />
                  {wide ? <Text style={{ fontSize: 12, fontWeight: "900", color: "#FFFFFF" }}>Download</Text> : null}
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: bt.line }}>
          {personAvatar(item.postedBy, 28)}
          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>
            Posted by <Text style={{ fontWeight: "900", color: bt.dark }}>{item.postedBy}</Text>
          </Text>
          {isAdmin && (
            <Pressable onPress={() => handleDeleteAnnouncement(item)} accessibilityRole="button" accessibilityLabel={`Delete notice ${item.title}`}
              style={(st: any) => ({ height: 32, paddingHorizontal: 11, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: alpha(RED, st.hovered ? 0.14 : 0.07) })}>
              <Trash2 size={13} color={RED} />
              <Text style={{ fontSize: 12, fontWeight: "900", color: RED }}>Delete</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  const noticesEmpty = (
    <View style={[card, { alignItems: "center", paddingVertical: 48, paddingHorizontal: 20 }, wide ? null : fin.float]}>
      <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: alpha(bt.accent, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Megaphone size={28} color={bt.accent} />
      </View>
      <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginTop: 14 }}>No notices yet</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>Notices posted by admins will appear here.</Text>
    </View>
  );

  const noticesPane = (
    <ScrollView style={{ flex: 1, minHeight: 0 }} showsVerticalScrollIndicator={wide} keyboardShouldPersistTaps="handled"
      contentContainerStyle={wide
        ? { padding: 22, gap: 16, width: "100%", maxWidth: 820, alignSelf: "center" }
        : { gap: 14, paddingBottom: tabSpace.contentPadding }}>
      {composeNotice}
      {announcements.length === 0 ? noticesEmpty : announcements.map(noticeCard)}
    </ScrollView>
  );

  // ============================== MODALS ==============================
  const dialog = (visible: boolean, onClose: () => void, children: React.ReactNode, sheetOnPhone = false) => (
    <Modal visible={visible} transparent animationType={sheetOnPhone && !wide ? "slide" : "fade"} onRequestClose={onClose}>
      <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: sheetOnPhone && !wide ? "flex-end" : "center", alignItems: "center", padding: sheetOnPhone && !wide ? 0 : 16 }}>
        <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: overlay }} onPress={onClose} accessibilityLabel="Close" />
        <View style={[{ width: "100%", maxWidth: sheetOnPhone && !wide ? undefined : 480, maxHeight: "90%", backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 20 },
          sheetOnPhone && !wide ? { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: insets.bottom + 16 } : { borderRadius: 24 }, fin.float]}>
          {children}
        </View>
      </View>
    </Modal>
  );

  const menuRow = (Icon: any, label: string, onPress: () => void, danger = false) => (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 14,
        backgroundColor: st.hovered || st.pressed ? (danger ? alpha(RED, 0.06) : bt.canvas) : "transparent" })}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: danger ? alpha(RED, 0.08) : alpha(bt.primary, 0.08) }}>
        <Icon size={17} color={danger ? RED : bt.primary} />
      </View>
      <Text style={{ fontSize: 14.5, fontWeight: "800", color: danger ? RED : bt.dark }}>{label}</Text>
    </Pressable>
  );

  const messageMenu = dialog(!!menuMsg, () => setMenuMsg(null), menuMsg ? (
    <>
      <View style={{ padding: 12, borderRadius: 16, backgroundColor: bt.canvas, marginBottom: 8 }}>
        <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.6 }}>
          {menuMsg.isSelf ? "Your message" : menuMsg.senderName}
          {menuMsg.sentAtMs ? ` · ${new Date(menuMsg.sentAtMs).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}
        </Text>
        <Text style={{ fontSize: 13.5, fontWeight: "600", color: bt.dark, marginTop: 4, lineHeight: 19 }} numberOfLines={3}>
          {menuMsg.text || menuMsg.attachment?.name || ""}
        </Text>
      </View>

      {!!menuMsg.text && menuRow(Copy, "Copy text", () => copyMessage(menuMsg))}
      {canChange(menuMsg) && (
        <>
          {menuRow(Pencil, "Edit", () => startEdit(menuMsg))}
          {menuRow(Trash2, "Delete for everyone", () => deleteMessage(menuMsg), true)}
        </>
      )}

      {menuMsg.isSelf && !canChange(menuMsg) && (
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, paddingHorizontal: 12, paddingVertical: 10, lineHeight: 18 }}>
          Messages can be edited or deleted only within 15 minutes of sending.
        </Text>
      )}
      {menuMsg.isSelf && canChange(menuMsg) && menuMsg.sentAtMs && (
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, paddingHorizontal: 12, paddingTop: 6, lineHeight: 17 }}>
          You can change this for {Math.max(1, Math.ceil((EDIT_WINDOW_MS - (Date.now() - menuMsg.sentAtMs)) / 60000))} more min. Everyone will see “edited”.
        </Text>
      )}
      <View style={{ marginTop: 12 }}>{ghostBtn("Close", () => setMenuMsg(null))}</View>
    </>
  ) : null, true);

  const createGroupModal = dialog(showNewChannelModal && isAdmin, () => setShowNewChannelModal(false), (
    <>
      {sheetHead(Users, "#7C3AED", "Create private group", "Only the people you add can see it", closeBtn(() => setShowNewChannelModal(false)))}
      <Text style={[smallLabel, { marginBottom: 8 }]}>Group name</Text>
      <TextInput value={newChannelName} onChangeText={setNewChannelName} placeholder="e.g. Mobile Sprint" placeholderTextColor={bt.low} maxLength={40}
        style={[fieldStyle, { height: 48, marginBottom: 14 }]} />

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Text style={smallLabel}>Add members</Text>
        <Pressable onPress={() => setSelectedIds([])} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.primary }}>Clear</Text>
        </Pressable>
      </View>
      {departments.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 10 }} contentContainerStyle={{ gap: 8 }}>
          {departments.map((d) => (
            <Pressable key={d} onPress={() => addWholeDepartment(d)} accessibilityRole="button" accessibilityLabel={`Add all of ${d}`}
              style={(st: any) => ({ height: 32, paddingHorizontal: 12, borderRadius: 10, justifyContent: "center", borderWidth: 1, borderColor: alpha(bt.primary, 0.25), backgroundColor: st.hovered ? alpha(bt.primary, 0.12) : alpha(bt.primary, 0.06) })}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: bt.primary }}>+ {d}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {searchBox(memberSearch, setMemberSearch, "Search by name, ID or department")}

      <ScrollView style={{ maxHeight: 240, marginTop: 10, borderRadius: 16, borderWidth: 1, borderColor: bt.border }} contentContainerStyle={{ padding: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 8, opacity: 0.7 }}>
          {checkBox(true)}
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{myName || currentEmpId} (you)</Text>
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }}>Admin</Text>
        </View>
        {pickList.map((member) => {
          const isChecked = selectedIds.includes(member.empId);
          return (
            <Pressable key={member.empId} onPress={() => toggleUserSelection(member.empId)} accessibilityRole="checkbox" accessibilityState={{ checked: isChecked }}
              style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 11, backgroundColor: isChecked ? alpha(bt.primary, 0.06) : st.hovered ? bt.canvas : "transparent" })}>
              {checkBox(isChecked)}
              <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{member.name}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, maxWidth: 140 }} numberOfLines={1}>{member.department || member.empId}</Text>
            </Pressable>
          );
        })}
        {pickList.length === 0 && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, padding: 8 }}>No employee matches.</Text>}
      </ScrollView>

      <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginTop: 10 }}>
        {selectedIds.length + 1} member{selectedIds.length === 0 ? "" : "s"} including you. Only they can see this group.
      </Text>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
        {ghostBtn("Cancel", () => setShowNewChannelModal(false), 1)}
        {primaryBtn(creatingGroup ? "Creating..." : "Create group", handleCreateChannel, { busy: creatingGroup, flex: 1 })}
      </View>
    </>
  ));

  const closeDm = () => { setShowDmModal(false); setDmSearch(""); };
  const dmModal = dialog(showDmModal, closeDm, (
    <>
      {sheetHead(MessageSquare, bt.primary, "New chat", "Pick anyone in the company", closeBtn(closeDm))}
      {searchBox(dmSearch, setDmSearch, "Search by name, ID or department")}
      <ScrollView style={{ maxHeight: 380, marginTop: 10 }} keyboardShouldPersistTaps="handled">
        {dmList.map((person) => (
          <Pressable key={person.empId} onPress={() => handleSelectDirectUser(person)} accessibilityRole="button" accessibilityLabel={`Chat with ${person.name}`}
            style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 9, borderRadius: 14, backgroundColor: st.hovered || st.pressed ? bt.canvas : "transparent" })}>
            {personAvatar(person.name, 40)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{person.name}</Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
                {person.empId}{person.department ? ` · ${person.department}` : ""}
              </Text>
            </View>
            <ChevronRight size={16} color={bt.low} />
          </Pressable>
        ))}
        {dmList.length === 0 && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, padding: 12 }}>No employee matches.</Text>}
      </ScrollView>
    </>
  ));

  const tag = (label: string, color: string) => (
    <View style={{ height: 20, paddingHorizontal: 7, borderRadius: 6, justifyContent: "center", backgroundColor: alpha(color, 0.1) }}>
      <Text style={{ fontSize: 10, fontWeight: "900", color }}>{label}</Text>
    </View>
  );
  const smallAction = (Icon: any, label: string, onPress: () => void, danger = false, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={(st: any) => ({ height: 34, paddingHorizontal: 12, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1,
        borderColor: danger ? alpha(RED, 0.25) : alpha(bt.primary, 0.25), backgroundColor: danger ? alpha(RED, st.hovered ? 0.12 : 0.06) : st.hovered ? alpha(bt.primary, 0.08) : bt.card })}>
      <Icon size={13} color={danger ? RED : bt.primary} />
      <Text style={{ fontSize: 12, fontWeight: "900", color: danger ? RED : bt.primary }}>{label}</Text>
    </Pressable>
  );

  const membersModal = dialog(showMemberList && chatType === "groups", () => setShowMemberList(false), (
    <>
      {sheetHead(addMode ? Plus : Users, groupTone(currentChannel?.type),
        addMode ? "Add members" : currentChannel?.name || "Group",
        addMode ? `${addIds.length} selected` : channelSubtitle(currentChannel, roomMembers.length || memberCount),
        closeBtn(() => (addMode ? setAddMode(false) : setShowMemberList(false)), addMode ? "back" : "x"))}

      {!addMode ? (
        <>
          {searchBox(memberFilter, setMemberFilter, "Search name, ID, designation or department")}
          {canManageMembers && (
            <View style={{ marginTop: 10 }}>
              {primaryBtn("Add members", () => { setAddMode(true); setAddIds([]); setAddSearch(""); }, { icon: <Plus size={16} color="#FFFFFF" /> })}
            </View>
          )}
          {!canManageMembers && currentChannel && currentChannel.type !== "CUSTOM" && (
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low, marginTop: 10 }}>
              {currentChannel.type === "GENERAL"
                ? "Everyone in the company is in this group automatically."
                : "Everyone in this department is in this group automatically."}
            </Text>
          )}

          <ScrollView style={{ flexGrow: 0, maxHeight: 420, marginTop: 10 }} keyboardShouldPersistTaps="handled">
            {membersShown.map((p) => {
              const self = p.empId === currentEmpId;
              const open = pickedMember === p.empId;
              return (
                <View key={p.empId} style={{ borderRadius: 14, marginBottom: 4, borderWidth: 1, borderColor: open ? bt.border : "transparent", backgroundColor: open ? bt.canvas : "transparent" }}>
                  <Pressable onPress={() => setPickedMember(open ? null : p.empId)} accessibilityRole="button"
                    style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 9, borderRadius: 14, backgroundColor: !open && st.hovered ? bt.canvas : "transparent" })}>
                    {personAvatar(p.name, 38, self)}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
                        {self && tag("YOU", bt.primary)}
                        {p.isAdmin && tag("ADMIN", "#D97706")}
                      </View>
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
                        {p.empId}{p.designation ? ` · ${p.designation}` : ""}{p.department ? ` · ${p.department}` : ""}
                      </Text>
                    </View>
                  </Pressable>
                  {open && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 10, paddingBottom: 10 }}>
                      {!self && smallAction(MessageSquare, "Message", () => memberMessage(p))}
                      {!self && smallAction(AtSign, "Tag in chat", () => memberTag(p))}
                      {canManageMembers && smallAction(Trash2, self ? "Leave group" : "Remove", () => removeMember(p), true, memberBusy)}
                      {self && !canManageMembers && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low, paddingVertical: 8 }}>This is you</Text>}
                    </View>
                  )}
                </View>
              );
            })}
            {roomMembers.length === 0 && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, padding: 12 }}>Loading members…</Text>}
            {roomMembers.length > 0 && membersShown.length === 0 && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, padding: 12 }}>No member matches.</Text>}
          </ScrollView>
        </>
      ) : (
        <>
          {searchBox(addSearch, setAddSearch, "Search employees by name, ID or department")}
          <ScrollView style={{ flexGrow: 0, maxHeight: 380, marginTop: 10 }} keyboardShouldPersistTaps="handled">
            {addCandidates.map((p) => {
              const on = addIds.includes(p.empId);
              return (
                <Pressable key={p.empId} onPress={() => setAddIds((prev) => (on ? prev.filter((x) => x !== p.empId) : [...prev, p.empId]))}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 9, borderRadius: 13, marginBottom: 2, backgroundColor: on ? alpha(bt.primary, 0.07) : st.hovered ? bt.canvas : "transparent" })}>
                  {checkBox(on)}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{p.empId}{p.department ? ` · ${p.department}` : ""}</Text>
                  </View>
                </Pressable>
              );
            })}
            {addCandidates.length === 0 && (
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, padding: 12 }}>
                {addSearch ? "No employee matches." : "Everyone is already in this group."}
              </Text>
            )}
          </ScrollView>
          <View style={{ marginTop: 12 }}>
            {primaryBtn(memberBusy ? "Adding…" : `Add ${addIds.length || ""} member${addIds.length === 1 ? "" : "s"}`, saveAddMembers,
              { disabled: addIds.length === 0, busy: memberBusy })}
          </View>
        </>
      )}
    </>
  ), true);

  const modals = (
    <>
      {messageMenu}
      {createGroupModal}
      {dmModal}
      {membersModal}
    </>
  );

  // ============================== LAYOUT ==============================
  if (wide) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        <ScreenContainer scrollable={false} fullWidth={true} webMaxWidth={1240} bottomPad={24}>
          {hero}
          <View style={[card, fin.float, { flex: 1, minHeight: 0, marginTop: -56, overflow: "hidden", flexDirection: activeTab === "channels" ? "row" : "column" }]}>
            {activeTab === "channels" ? (
              <>
                <View style={{ width: 340, borderRightWidth: 1, borderRightColor: bt.line, minHeight: 0 }}>{listPane}</View>
                <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{chatOpen ? chatPane : pickChatPlaceholder}</View>
              </>
            ) : (
              noticesPane
            )}
          </View>
        </ScreenContainer>
        {modals}
      </View>
    );
  }

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
        {phoneChat ? (
          <View style={{ flex: 1, backgroundColor: bt.canvas, paddingBottom: insets.bottom + 6 }}>{chatPane}</View>
        ) : (
          <View style={{ flex: 1, backgroundColor: bt.canvas }}>
            {hero}
            <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 16, marginTop: -46, paddingBottom: activeTab === "channels" ? tabSpace.contentPadding - 8 : 0 }}>
              {activeTab === "channels" ? (
                <View style={[card, fin.float, { flex: 1, minHeight: 0, overflow: "hidden" }]}>{listPane}</View>
              ) : (
                noticesPane
              )}
            </View>
          </View>
        )}
      </SafeAreaView>
      {modals}
    </View>
  );
}
