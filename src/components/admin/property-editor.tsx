"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  useForm,
  useFieldArray,
  type Resolver,
  type Control,
  type UseFormRegister,
  type UseFormSetValue,
  type UseFormWatch,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  propertySchema,
  publishablePropertySchema,
  CATEGORY_LABEL,
  PROPERTY_CATEGORIES,
  STUDIO_TYPE_SUGGESTIONS,
  AREA_SUGGESTIONS,
  TOKEN_COST_LABEL,
  TOKEN_COST_VALUES,
  DATA_LICENSES,
  DATA_LICENSE_LABEL,
  DATA_LICENSE_DESC,
  type Property,
  type Asset,
  type DataLicense,
} from "@/lib/schemas";
import {
  AFTER_FREE_PERIOD_ACTIONS,
  AFTER_FREE_PERIOD_LABEL,
  dataSalePeriodStatus,
  type DataSaleFreePeriod,
} from "@/lib/settings-schema";
import {
  saveDraftAction,
  publishAction,
  unpublishAction,
  requestReviewAction,
  resendStudioReviewMailAction,
  setStudioConfirmedAction,
  setStudioChangesRequestedAction,
  setDataSaleConsentAction,
  withdrawReviewAction,
  archiveAction,
  deleteAction,
} from "@/app/admin/_actions";
import FileDropzone from "@/components/admin/file-dropzone";
import AssetPickerModal from "./asset-picker-modal";
import SlugEditor from "./slug-editor";
import PropertyOwnerPanel from "./property-owner-panel";
import { usePreviewCapture } from "./use-preview-capture";
import { PanoPreview } from "@/components/pano-preview";
import { deferCleanup, flushCleanups } from "./deferred-cleanup";
import { buildViewerUrl } from "@/lib/viewer";
import { publishReadiness, reviewReadiness } from "@/lib/publish-readiness";
import PublishFlowPanel from "@/components/admin/publish-flow-panel";
import StudioPhotoInbox from "@/components/admin/studio-photo-inbox";
import type { StudioPhoto } from "@/lib/studio-photo-intake";
import { EMPTY_PUBLISH_FLOW, PUBLISH_DISPLAY_LABEL, publishDisplayStage, publishStage, publishWarnings, type PublishStage } from "@/lib/publish-flow";
import { missingEnglishFields } from "@/lib/property-english";
import { EMPTY_DATA_SALE_CONSENT } from "@/lib/data-sale-consent";
import { createPropertyWriteQueue } from "@/lib/property-write-queue";
import { publishedEnglishUpdates } from "@/lib/published-english-updates";
import { applyExtendedLicensePricing, suggestIndiePrice } from "@/lib/license-options";
import { receiveSceneAttachment, sceneRefreshDecision, sceneRequest, SceneHttpError, sourceRefreshDecision, type SceneSession } from "@/lib/scene-edit-client";
import styles from "./property-editor.module.css";
import SceneEditor, { type SceneAttached } from "./scene-editor";
import { displaySceneSizeMb } from "@/lib/scene-size";

/**
 * 入力ステップ。⚠ 並び順 = 実際に埋める順番。ここを変えたら本文側の
 * `step === "..."` ブロックの並びも合わせること（上から順に読める状態を保つ）。
 *
 * ── 2026-07-30 の分割 ──────────────────────────────────
 * 以前は 6 ステップで、02「仕様・設備」に住所・アクセス・料金・ルール・実績・
 * タグ・図面まで詰まっていた（39欄 / 3590px）。名前と中身が一致せず
 * 「作りづらい」の主因だったので、作業の単位で切り直した。
 * 料金が 01（時間/日料金）と 02（最低利用時間・ロケハン費）に分かれていた問題も
 * 「料金」ステップへ寄せて解消する。
 * `admin: true` は運営専用（スタジオには出さない）。
 */
const STEPS = [
  { id: "basic", label: "基本情報" },
  { id: "specs", label: "仕様・設備" },
  { id: "terms", label: "利用条件" },
  { id: "pricing", label: "料金" },
  { id: "photos", label: "写真" },
  // 2026-08-13: 「3DGS データ」と「3DGS 注釈・メタ」は同じ作業の続きなのに
  // ステップが分かれており往復が必要だった（運用担当の指摘）。1つに統合した。
  { id: "splat", label: "3DGS データ", admin: true },
  { id: "publish", label: "公開設定", admin: true },
] as const;

type StepId = (typeof STEPS)[number]["id"];

export default function PropertyEditor({
  initial,
  isAdmin = false,
  studioPhotos = [],
}: {
  initial: Property;
  /** 運営のみ 3DGS を編集できる。studio には読み取り専用で見せる。 */
  isAdmin?: boolean;
  /** スタジオが確認メールから送ってきた写真（2026-09-26）。運営のときだけ渡る。 */
  studioPhotos?: StudioPhoto[];
}) {
  const router = useRouter();
  const [step, setStep] = useState<StepId>("basic");
  // 英語(EN)欄は 2026-08-13 にエディターから引っ込めた（本人指示）。EN は公開作業の
  // ときに運営がAI翻訳して埋めるので、掲載者にも運営にも入力させる場面が無い。
  // ⚠ 各EN入力ブロックは残してある（この定数を true にすれば元どおり出る）。値自体は
  //   フォーム状態に保持されるので、UIを隠しても既存のEN訳が消えることはない。
  const showEn = false;
  // 3DGSデータ行の開閉。行IDごとに保持し、既定は畳んだ状態。
  // ⚠ ファイル1件ごとに販売設定・無料期間・ライセンスまで並ぶので、
  //   全部開くと3件で5000pxを超える（実測 41欄/5399px）。
  const [splatOpen, setSplatOpen] = useState<Record<string, boolean>>({});
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [publishing, startPublish] = useTransition();
  const [publishError, setPublishError] = useState<string | null>(null);
  // 公開ワークフロー（公開申請・再送など）の結果メッセージ（2026-09-20）。
  const [flowNotice, setFlowNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pickImageFor, setPickImageFor] = useState<null | "cover" | "gallery">(null);
  const [previewItemIdx, setPreviewItemIdx] = useState<number | null>(null);
  const [aiTagsLoading, setAiTagsLoading] = useState(false);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiLocationLoading, setAiLocationLoading] = useState(false);
  const [aiLocationError, setAiLocationError] = useState<string | null>(null);
  const [aiTagsNote, setAiTagsNote] = useState<string | null>(null);
  const [addrLoading, setAddrLoading] = useState(false);
  const [addrError, setAddrError] = useState<string | null>(null);
  // タイムスタンプは new Date(...).getHours() 等でローカル(JST)整形するが、
  // SSR は Cloudflare Workers 上で UTC 実行されるため、サーバは UTC・クライアントは
  // JST で異なるテキストを描画し React #418（hydration text mismatch）を起こす。
  // mounted は SSR/初回クライアント描画とも false（＝同一テキスト）で、マウント後に
  // true へ切り替えてローカル時刻を出す。これで初期HTMLが一致し hydration が成立する。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const capture = usePreviewCapture();
  // ⚠ effect の依存にはメンバー式(capture.xxx)ではなくローカルに展開した値を使う。
  //    メンバー式のままだと exhaustive-deps が「capture 全体」を要求し、
  //    毎レンダー新しくなるオブジェクトを依存に入れる＝effectが毎回走る、
  //    という悪化を招く（実際に警告が出ていた）。
  const { capturedUrl, capturedIdx, clearResult, queueCaptures } = capture;
  // プレビュー動画生成の録画前ウォームアップ追加時間。重いシーンで画質が
  // 乗り切る前に録画が始まるとボケるため +3秒 待つ。
  // ⚠ 2026-08-13: 以前はチェックボックスで都度ON/OFFさせていたが、運用上は
  //   常にONで良く「選ばせる必要がない」という判断で常時適用に変更（本人指示）。
  //   3秒の待ちよりボケた動画を作り直す方がはるかに高くつく。
  const captureWarmupMs = 3000;
  const startCaptureRef = useRef(capture.startCapture);
  useEffect(() => { startCaptureRef.current = capture.startCapture; }, [capture.startCapture]);

  const form = useForm<Property>({
    // zod's input type (fields with .default() are optional) differs from the
    // output Property type; the resolver is sound at runtime, so pin its type.
    resolver: zodResolver(propertySchema) as Resolver<Property>,
    defaultValues: initial,
    mode: "onBlur",
  });

  const { register, watch, control, getValues, setValue, reset, formState } = form;

  const galleryArray = useFieldArray({
    control,
    name: "gallery",
  });
  const tagsArray = useFieldArray({
    control,
    // @ts-expect-error react-hook-form doesn't love primitive arrays; this works at runtime
    name: "tags",
  });
  const splatItemsArray = useFieldArray({
    control,
    name: "splatItems",
  });
  const blueprintsArray = useFieldArray({
    control,
    name: "blueprints",
  });
  const ratePlansArray = useFieldArray({ control, name: "ratePlans" });
  const rateSurchargesArray = useFieldArray({ control, name: "rateSurcharges" });

  // ── マルチタブ楽観ロック（クライアント側）──
  // 最後にサーバーで確定した updatedAt を保持し、保存のたびにサーバーへ渡す。
  // サーバー値と食い違う＝別タブが先に保存 → 衝突。以後の autosave を止めて
  // 「再読み込みしてください」を表示（古い内容での無言上書きを防ぐ）。
  const baseUpdatedAtRef = useRef<string | undefined>(initial.updatedAt);
  const conflictRef = useRef(false);
  // 同一タブ内の「保存の多重発火」を直列化するためのフラグ。
  //  - saveInFlightRef: いま1本の保存が実行中か。
  //  - pendingSaveRef : 実行中に来た保存要求を1本に畳み込み、完了後に流す。
  // これがないと、動画キャプチャ完了(複数行)＋debounce watch が短時間に
  // 複数の onSaveDraft を同時発火し、どれもが「実行中の保存が返す前の古い
  // baseUpdatedAt」を expectedUpdatedAt に使ってしまう。サーバは毎回 updatedAt を
  // 新しくするため、後続の保存が自分自身の直前の保存と衝突判定され、
  // 単独タブなのに「別タブで更新」という誤検知（＝autosave 停止）を起こす。
  // 直列化すれば expectedUpdatedAt は常に直前の保存が返した最新値になる。
  const saveInFlightRef = useRef(false);
  const pendingSaveRef = useRef(false);
  const writeQueueRef = useRef(createPropertyWriteQueue());
  const statusWriteInFlightRef = useRef(false);
  const stopForConflict = useCallback(() => {
    conflictRef.current = true;
    setSaveError("別のタブ（または別の端末）でこの物件が更新されています。上書き事故を防ぐため自動保存を停止しました。ページを再読み込みしてから編集を続けてください。");
  }, []);

  // 下書き保存はフォーム全体のバリデーションでゲートしない（下書きは不完全でも
  // 保存できるべき）。getValues() を直接サーバーへ送り、サーバー側の寛容な
  // propertySchema で検証。失敗は無言にせず画面に表示する。
  const onSaveDraft = useCallback(() => {
    if (conflictRef.current) return; // 衝突検出後は再読み込みまで保存停止
    // 既に保存中なら、新規保存を同時発火せず「あとで1本だけ」に畳み込む。
    // （直列化しないと自分自身の直前保存と updatedAt が食い違い誤衝突する）
    if (saveInFlightRef.current) {
      pendingSaveRef.current = true;
      return;
    }
    saveInFlightRef.current = true;
    setSaveError(null);
    startSave(async () => {
      try {
        await writeQueueRef.current(async () => {
        if (conflictRef.current) return;
        const data = getValues();
        const res = await saveDraftAction(data, {
          expectedUpdatedAt: baseUpdatedAtRef.current,
        });
        if (!res.ok) {
          // 公開中の物件で必須項目を空にした等は衝突ではない。理由を出して自動保存は続ける。
          if ("error" in res && res.error) { setSaveError(res.error); return; }
          stopForConflict();
          return;
        }
        baseUpdatedAtRef.current = res.updatedAt;
        flushCleanups(initial.id);
        setSavedAt(new Date().toISOString());
        setSaveError(null);
        // ⚠ ここで router.refresh() を呼んではいけない（2026-08-13 に撤去）。
        //   App Router は refresh のたびにページ先頭へスクロールを戻す
        //   （html の scroll-behavior:smooth と相まって、ゆっくり上へ吸い込まれる）。
        //   下書き保存は 1.5 秒 debounce で常時走り、3DGS アップロード中や
        //   プレビュー動画の生成完了でも走るため、作業中ずっと画面が上へ
        //   流されていた（実測: 60 秒で scrollY 861 → 0）。
        //   サーバー側 saveDraftAction の revalidatePath は残してあるので、
        //   他ページ（物件一覧など）は次に開いた時点で最新になる。
        //   この画面の表示の正はフォーム(RHF)側の値で、savedAt/baseUpdatedAt も
        //   ここで更新しているため RSC の再取得は不要。
        });
      } catch (e) {
        console.error(e);
        setSaveError(
          e instanceof Error
            ? `保存に失敗しました: ${e.message}`
            : "保存に失敗しました（入力内容をご確認ください）",
        );
      } finally {
        saveInFlightRef.current = false;
        // 実行中に溜まった保存要求があれば、最新の baseUpdatedAt で1本だけ流す。
        if (pendingSaveRef.current && !conflictRef.current) {
          pendingSaveRef.current = false;
          onSaveDraftRef.current?.();
        }
      }
    });
  }, [getValues, startSave, stopForConflict, initial.id]);
  // onSaveDraft を finally から自己参照するための ref（宣言順の循環を避ける）。
  const onSaveDraftRef = useRef<typeof onSaveDraft>(onSaveDraft);
  useEffect(() => { onSaveDraftRef.current = onSaveDraft; }, [onSaveDraft]);

  const autoSaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // 「1.5秒の待機中で、まだ保存に入っていない変更があるか」。
  // タイマーID(autoSaveTimer)は発火後も残るため、待機中かどうかの判定には使えない。
  const autoSavePendingRef = useRef(false);
  const sceneEditWindowsRef = useRef(new Map<Window, string>());
  // 物件編集の中に埋め込んで開いている3DGS編集（シーンID）。null なら閉じている。
  const [inlineSceneId, setInlineSceneId] = useState<string | null>(null);
  const inlineSceneKeysRef = useRef(new Set<string>());
  const sceneMessagesRef = useRef(new Set<string>());
  const sceneRefreshExpectedRef = useRef<string | null>(null);
  // 3DGS編集を保存したシーン。物件の再読込が済んだら回転プレビュー動画を撮り直す（2026-09-21）。
  // 編集で初期視点や置いた物が変わるので、古い動画のままだと一覧と中身が食い違う。
  const sceneRecaptureRef = useRef(new Set<string>());
  useEffect(() => {
    const expected = sceneRefreshExpectedRef.current;
    const decision = sceneRefreshDecision(expected, baseUpdatedAtRef.current, initial.updatedAt,
      autoSavePendingRef.current || pendingSaveRef.current || saveInFlightRef.current || statusWriteInFlightRef.current);
    if (decision === "wait") return;
    sceneRefreshExpectedRef.current = null;
    // A user can type while server refresh is in flight. Never reset those new edits.
    if (decision === "conflict") {
      stopForConflict();
      return;
    }
    reset(initial);
    for (const sceneId of sceneRecaptureRef.current) {
      const idx = (initial.splatItems ?? []).findIndex(item => item.id === sceneId);
      const url = idx >= 0 ? initial.splatItems?.[idx]?.splatUrl : "";
      if (url) startCaptureRef.current(url, initial.id, idx, captureWarmupMs);
    }
    sceneRecaptureRef.current.clear();
    // reset notifies RHF watch synchronously; discard that programmatic debounce while frozen.
    clearTimeout(autoSaveTimer.current);
    autoSavePendingRef.current = false;
    pendingSaveRef.current = false;
    baseUpdatedAtRef.current = initial.updatedAt;
    conflictRef.current = false;
    setSaveError(null);
    setSavedAt(initial.updatedAt ?? null);
  }, [initial, reset, stopForConflict]);
  const hasPendingPropertyChanges = useCallback(() => sourceRefreshDecision({
    pending: autoSavePendingRef.current || pendingSaveRef.current,
    inFlight: saveInFlightRef.current,
    statusInFlight: statusWriteInFlightRef.current,
    failed: Boolean(saveError) || conflictRef.current,
  }) === "conflict", [saveError]);
  useEffect(() => {
    const onSceneSaved = (event: MessageEvent) => {
      receiveSceneAttachment(event, {
        origin: location.origin, propertyId: initial.id,
        windows: sceneEditWindowsRef.current, seen: sceneMessagesRef.current,
        hasPendingChanges: hasPendingPropertyChanges,
        // Freeze before refresh: an old debounce/unmount save must never restore the old scene URL.
        freeze: () => { conflictRef.current = true; clearTimeout(autoSaveTimer.current); },
        conflict: stopForConflict,
        reload: () => {
          if (typeof event.data.sceneId === "string") sceneRecaptureRef.current.add(event.data.sceneId);
          autoSavePendingRef.current = false;
          pendingSaveRef.current = false;
          sceneRefreshExpectedRef.current = event.data.updatedAt;
          // Preserve exact child Window references for its second and later saves.
          router.refresh();
        },
      });
    };
    window.addEventListener("message", onSceneSaved);
    return () => window.removeEventListener("message", onSceneSaved);
  }, [hasPendingPropertyChanges, initial.id, router, stopForConflict]);
  const openSceneEditor = async (idx: number) => {
    if (hasPendingPropertyChanges()) {
      setSaveError("物件の保存が完了してから、もう一度「編集」を押してください。");
      if (!conflictRef.current) onSaveDraft();
      return;
    }
    // RHF's field-array key is not the persisted scene ID.
    const scene = getValues(`splatItems.${idx}`);
    if (!scene?.id || !scene.splatUrl) return;
    // 2026-09-19: 物件編集内の埋め込みは狭くて編集しづらいとの指摘で、画面いっぱいの
    // 別ウィンドウで開く。ポップアップはクリック直後（await 前）に開かないとブロックされる。
    // ブロックされた場合だけ、従来どおりシーン欄の中に埋め込んで開く。
    const width = Math.max(960, screen.availWidth), height = Math.max(640, screen.availHeight);
    const child = window.open("about:blank", `scene-edit-${scene.id}`, `popup,width=${width},height=${height},left=0,top=0`);
    try {
      const result: SceneSession = await sceneRequest({ action: "target", propertyId: initial.id, sceneId: scene.id }, new AbortController().signal);
      const currentScene = getValues("splatItems").find(item => item.id === scene.id);
      if (hasPendingPropertyChanges() || result.target.propertyId !== initial.id || result.target.sceneId !== scene.id || result.target.expectedUpdatedAt !== baseUpdatedAtRef.current || result.target.previousUrl !== currentScene?.splatUrl) {
        child?.close();
        stopForConflict();
        return;
      }
      setPreviewItemIdx(null);
      if (child) {
        sceneEditWindowsRef.current.set(child, scene.id);
        child.location.href = `/scene-edit/${encodeURIComponent(initial.id)}/${encodeURIComponent(scene.id)}`;
        child.focus();
      } else {
        setInlineSceneId(scene.id);
      }
    } catch (error) {
      child?.close();
      const code = error instanceof SceneHttpError ? error.code : "";
      setSaveError(
        code === "published_admin_only" ? "公開中の物件は管理者のみ3DGSを編集できます。下書きに戻すか、管理者に依頼してください。"
        : code === "source_too_large" ? "この3DGSはオンライン編集できるサイズ（1GB）を超えています。"
        : "保存済みのシーンを確認できませんでした。物件を保存し、ログイン状態を確認してから開き直してください。",
      );
    }
  };
  const onInlineSceneAttached = (data: SceneAttached) => {
    if (data.propertyId !== initial.id || inlineSceneKeysRef.current.has(data.key)) return;
    inlineSceneKeysRef.current.add(data.key);
    const pending = hasPendingPropertyChanges();
    // Freeze before refresh: an old debounce/unmount save must never restore the old scene URL.
    conflictRef.current = true;
    clearTimeout(autoSaveTimer.current);
    if (pending) { stopForConflict(); return; }
    autoSavePendingRef.current = false;
    pendingSaveRef.current = false;
    sceneRefreshExpectedRef.current = data.updatedAt;
    sceneRecaptureRef.current.add(data.sceneId);
    router.refresh();
  };
  const revertSceneVersion = async (idx: number, versionKey: string) => {
    if (hasPendingPropertyChanges()) {
      setSaveError("物件の保存が完了してから、もう一度「この版に戻す」を押してください。");
      if (!conflictRef.current) onSaveDraft();
      return;
    }
    const scene = getValues(`splatItems.${idx}`);
    if (!scene?.id || !baseUpdatedAtRef.current) return;
    if (!confirm("この版のビューアー表示に戻します。公開中の物件では閲覧者にもすぐ反映されます。販売用データは変わりません。よろしいですか？")) return;
    try {
      const result = await sceneRequest({ action: "revert", propertyId: initial.id, sceneId: scene.id, versionKey, expectedUpdatedAt: baseUpdatedAtRef.current }, new AbortController().signal);
      // Same refresh path as a scene save: freeze autosave, then reload server state.
      conflictRef.current = true;
      clearTimeout(autoSaveTimer.current);
      autoSavePendingRef.current = false;
      pendingSaveRef.current = false;
      sceneRefreshExpectedRef.current = result.updatedAt;
      router.refresh();
    } catch (error) {
      if (error instanceof SceneHttpError && error.status === 409) stopForConflict();
      else setSaveError("前の版に戻せませんでした。ページを再読み込みしてから、もう一度お試しください。");
    }
  };
  const triggerAutoSave = useCallback(
    (delayMs = 0) => {
      clearTimeout(autoSaveTimer.current);
      if (delayMs === 0) {
        autoSavePendingRef.current = false;
        onSaveDraft();
      } else {
        autoSavePendingRef.current = true;
        autoSaveTimer.current = setTimeout(() => {
          autoSavePendingRef.current = false;
          onSaveDraft();
        }, delayMs);
      }
    },
    [onSaveDraft],
  );

  // ⚠ アンマウント時は待機中の保存を「捨てる」のではなく必ず流し切る（2026-08-13）。
  //   以前は clearTimeout するだけだったため、入力してから 1.5 秒の debounce が
  //   確定する前に別ページへ移動すると、その入力が無言で消えていた
  //   （実測: 入力 300ms 後に離脱 → 保存されず / 3 秒待って離脱 → 保存される）。
  //   打合せで挙がった「開くを押して戻るとデータが消えることがある」の正体。
  //   startSave(useTransition) はアンマウント済みコンポーネントの state 更新に
  //   なるため使わず、同じ保存キュー経由で送る（結果の表示先はもう無い）。
  useEffect(() => {
    const enqueue = writeQueueRef.current;
    return () => {
      clearTimeout(autoSaveTimer.current);
      if (!autoSavePendingRef.current || conflictRef.current) return;
      autoSavePendingRef.current = false;
      void enqueue(async () => {
        if (conflictRef.current) return;
        const res = await saveDraftAction(getValues(), {
          expectedUpdatedAt: baseUpdatedAtRef.current,
        });
        if (res.ok) { baseUpdatedAtRef.current = res.updatedAt; flushCleanups(initial.id); }
        else conflictRef.current = true;
      }).catch(() => {});
    };
  }, [getValues, initial.id]);

  // タブを閉じる・リロード・外部サイトへ移動する場合はアンマウントの後始末が
  // 走らない（かつ非同期の保存も完了しない）ので、待機中の変更があるときだけ
  // ブラウザ標準の離脱確認を出す。待機は最大1.5秒なので通常は一切出ない。
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!autoSavePendingRef.current && !saveInFlightRef.current && !statusWriteInFlightRef.current) return;
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // 360° プレビュー（開始位置の 6 面画像）があるか。シーン（ZIP）ごとにサーバーへ聞く（2026-11-19 動画から切り替え）。
  //   true = あり / false = なし / null = 対応していない形式（ZIP 以外）。未取得の間は undefined。
  const [panoHave, setPanoHave] = useState<Record<string, boolean | null>>({});
  const splatUrlsKey = (watch("splatItems") ?? []).map((it) => it?.splatUrl || "").join("\n");
  useEffect(() => {
    let alive = true;
    for (const u of splatUrlsKey.split("\n")) {
      if (!u || u in panoHave) continue;
      fetch(`/api/admin/pano-upload?splatUrl=${encodeURIComponent(u)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { exists?: boolean; supported?: boolean } | null) => {
          if (!alive || !j) return;
          setPanoHave((m) => ({ ...m, [u]: j.supported ? !!j.exists : null }));
        })
        .catch(() => {});
    }
    return () => { alive = false; };
    // panoHave は「まだ聞いていない URL」の判定にだけ使う（入れると結果が来るたびに聞き直す）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splatUrlsKey]);

  useEffect(() => {
    if (capturedUrl?.startsWith("pano:") && capturedIdx !== null) {
      const u = getValues(`splatItems.${capturedIdx}.splatUrl`);
      if (u) setPanoHave((m) => ({ ...m, [u]: true }));
      clearResult();
      return;
    }
    if (capturedUrl && capturedIdx !== null) {
      const prevUrl = getValues(`splatItems.${capturedIdx}.previewVideoUrl`);
      setValue(`splatItems.${capturedIdx}.previewVideoUrl`, capturedUrl, { shouldDirty: true });
      triggerAutoSave();
      clearResult();
      if (prevUrl && prevUrl !== capturedUrl) {
        deferCleanup(initial.id, prevUrl);
      }
    }
  }, [capturedUrl, capturedIdx, setValue, getValues, triggerAutoSave, clearResult, initial.id]);

  // 360° プレビューが無いシーンは開いたときに自動で撮る（2026-11-19 動画から切り替え。サーバーの答えが揃ってから 1 回だけ）
  const autoQueuedRef = useRef(false);
  useEffect(() => {
    if (autoQueuedRef.current) return;
    const items = initial.splatItems ?? [];
    if (items.some((it) => it.splatUrl && !(it.splatUrl in panoHave))) return;
    const missing = items
      .map((it, idx) => ({ ...it, idx }))
      .filter((it) => it.splatUrl && panoHave[it.splatUrl] === false);
    if (missing.length > 0) {
      autoQueuedRef.current = true;
      queueCaptures(
        missing.map((it) => ({ splatUrl: it.splatUrl, propertyId: initial.id, itemIdx: it.idx })),
      );
    }
  }, [initial.splatItems, initial.id, queueCaptures, panoHave]);

  // Debounced auto-save: any form change triggers save after 1.5s of inactivity
  // ⚠ react-hooks/incompatible-library はここでは想定内。react-hook-form の
  //    watch() は購読を返す仕様で React Compiler がメモ化できないため、
  //    このコンポーネントは最適化がスキップされる。RHF を使う設計上の
  //    トレードオフで、バグではない（watch の戻り値をメモ化された子へ
  //    渡していないので stale UI も起きない）。RHF をやめない限り解消しない。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/incompatible-library
    const sub = watch(() => {
      triggerAutoSave(1500);
    });
    return () => sub.unsubscribe();
  }, [watch, triggerAutoSave]);

  const onPublish = () => {
    if (conflictRef.current || statusWriteInFlightRef.current) return;
    setPublishError(null);
    const data = getValues();
    const result = publishablePropertySchema.safeParse(data);
    if (!result.success) {
      // 同一フィールドで複数ルールが同じ文言を出すことがあるため重複排除する。
      const msgs = Array.from(
        new Set(result.error.issues.map((i) => i.message)),
      );
      setPublishError(msgs.join(" / "));
      return;
    }
    // 公開申請・スタジオ確認を経ていない公開は、止めはしないが必ず一度確認する（2026-09-20）。
    const warnings = publishWarnings({
      publishRequestedAt: getValues("publishRequestedAt"),
      publishFlow: getValues("publishFlow"),
    });
    if (warnings.length > 0 && !confirm(`${warnings.join("\n")}\nこのまま公開しますか？`)) return;
    setFlowNotice(null);
    statusWriteInFlightRef.current = true;
    startPublish(async () => {
      try {
        await writeQueueRef.current(async () => {
          if (conflictRef.current) return;
          // Read after earlier saves finish; edits typed while waiting belong
          // to this publication too. Never reset the rest of the live form.
          const data = publishablePropertySchema.parse(getValues());
          const res = await publishAction(data, { expectedUpdatedAt: baseUpdatedAtRef.current });
          if (!res.ok) { stopForConflict(); return; }
          baseUpdatedAtRef.current = res.updatedAt;
          flushCleanups(initial.id);
          // Publication generates EN fields on the server. Reconcile those
          // before autosave resumes without resetting edits made in flight.
          {
            const english = publishedEnglishUpdates(data, getValues(), res.property);
            for (const update of english.updates) setValue(update.path, update.value);
            if (english.textEn) setValue("textEn", english.textEn);
          }
          setValue("status", res.status);
          setValue("publishRequestedAt", res.property.publishRequestedAt);
          setValue("publishFlow", res.property.publishFlow);
          setSavedAt(new Date().toISOString());
        });
      } catch (e) {
        console.error(e);
        setPublishError(String(e));
      } finally {
        statusWriteInFlightRef.current = false;
      }
    });
  };

  const onUnpublish = () => {
    if (conflictRef.current || statusWriteInFlightRef.current) return;
    statusWriteInFlightRef.current = true;
    setPublishError(null);
    startPublish(async () => {
      try {
        await writeQueueRef.current(async () => {
          if (conflictRef.current) return;
          const res = await unpublishAction(initial.id, { expectedUpdatedAt: baseUpdatedAtRef.current });
          if (!res.ok) {
            if ("conflict" in res) stopForConflict();
            else throw new Error("物件が見つかりません");
            return;
          }
          baseUpdatedAtRef.current = res.updatedAt;
          flushCleanups(initial.id);
          setValue("status", res.status);
          // 公開停止で申請まわりはサーバー側で白紙に戻る（resetReview）。画面も合わせる。
          setValue("publishRequestedAt", null);
          setValue("publishFlow", { ...EMPTY_PUBLISH_FLOW, publishedAt: getValues("publishFlow")?.publishedAt ?? null });
          setSavedAt(new Date().toISOString());
        });
      } catch (e) {
        setPublishError(String(e));
      } finally {
        statusWriteInFlightRef.current = false;
      }
    });
  };

  // ─── 公開ワークフロー（2026-09-20）─────────────────────────────
  // 公開申請・再送・確認済み・取り下げは、どれも「サーバーで物件を書き換えて updatedAt が進む」
  // 操作。autosave と順序が前後すると楽観ロックが誤衝突するので、公開と同じ書き込みキューに
  // 直列化し、結果の updatedAt とサーバ管理フィールドだけをフォームへ反映する。
  type FlowResult =
    | { ok: true; updatedAt: string | undefined; property: Property }
    | { ok: false; conflict?: true; error: string };
  const runFlow = (
    fn: () => Promise<FlowResult>,
    onDone: (saved: Property, before: Property) => string,
  ) => {
    if (conflictRef.current || statusWriteInFlightRef.current) return;
    statusWriteInFlightRef.current = true;
    setPublishError(null);
    setFlowNotice(null);
    startPublish(async () => {
      try {
        await writeQueueRef.current(async () => {
          if (conflictRef.current) return;
          const before = getValues();
          const res = await fn();
          if (!res.ok) {
            if (res.conflict) stopForConflict();
            else setPublishError(res.error);
            return;
          }
          baseUpdatedAtRef.current = res.updatedAt;
          flushCleanups(initial.id);
          setValue("publishRequestedAt", res.property.publishRequestedAt);
          setValue("publishFlow", res.property.publishFlow);
          setFlowNotice(onDone(res.property, before));
          setSavedAt(new Date().toISOString());
        });
      } catch (e) {
        console.error(e);
        setPublishError(String(e));
      } finally {
        statusWriteInFlightRef.current = false;
      }
    });
  };

  const onRequestReview = ({ skipMail }: { skipMail: boolean }) =>
    runFlow(
      // フォームの最新値ごと送る（publishAction と同じ。未保存の編集も申請内容に含める）。
      () => requestReviewAction(getValues(), { expectedUpdatedAt: baseUpdatedAtRef.current, skipMail }),
      (saved, before) => {
        // サーバーで自動翻訳された EN 欄をフォームへ取り込む（入力中の編集は潰さない）。
        {
          const english = publishedEnglishUpdates(before, getValues(), saved);
          for (const update of english.updates) setValue(update.path, update.value);
          if (english.textEn) setValue("textEn", english.textEn);
        }
        const f = saved.publishFlow;
        if (f.studioNotifyMode === "sent") return `公開申請中にしました。確認メールを ${f.studioNotifiedTo} へ送信しました。`;
        if (f.studioNotifyMode === "dry-run")
          return `公開申請中にしました。この環境はメールのドライランのため、${f.studioNotifiedTo} へは実際には送信していません（ログに出力）。`;
        return "公開申請中にしました（確認メールは送っていません）。";
      },
    );
  const onResendStudioMail = () =>
    runFlow(
      () => resendStudioReviewMailAction(initial.id),
      (saved) =>
        saved.publishFlow.studioNotifyMode === "dry-run"
          ? "ドライランのため実際には送信していません（ログに出力）。"
          : `確認メールを ${saved.publishFlow.studioNotifiedTo} へ送信しました。`,
    );
  const onSetStudioConfirmed = (confirmed: boolean) =>
    runFlow(
      () => setStudioConfirmedAction(initial.id, confirmed),
      () => (confirmed ? "スタジオ確認済みとして記録しました。" : "スタジオ確認済みの記録を外しました。"),
    );
  // 修正の依頼あり（2026-10-08）。記録中はみなし承認（再確認メール・自動公開）が止まる。
  const onSetChangesRequested = (requested: boolean) =>
    runFlow(
      () => setStudioChangesRequestedAction(initial.id, requested),
      () =>
        requested
          ? "修正の依頼ありとして記録しました。みなし承認は止まります。"
          : "修正の依頼の記録を外しました。",
    );
  // 3Dデータ販売の許諾を運営が手で記録する（2026-09-26。電話・口頭で返事が来たとき）。
  const onSetDataSale = (answer: "granted" | "declined" | "reset") =>
    runFlow(
      () => setDataSaleConsentAction(initial.id, answer),
      () =>
        answer === "granted"
          ? "3Dデータ販売の許諾を記録しました。"
          : answer === "declined"
            ? "3Dデータは販売しない、として記録しました。"
            : "3Dデータ販売の回答の記録を外しました。",
    );
  const onWithdrawReview = () =>
    runFlow(
      () => withdrawReviewAction(initial.id),
      () => "公開申請を取り下げ、下書きに戻しました。",
    );

  // ⚠ 呼び出し元の「Danger zone」ブロックは 2026-08-13 に非表示化した（本人指示）。
  //    復活させるときにそのまま使えるよう、ハンドラ本体は残してある。
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onArchive = () => {
    if (!confirm("この物件をアーカイブしますか？")) return;
    startPublish(async () => {
      await archiveAction(initial.id);
      router.refresh();
    });
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onDelete = () => {
    if (!confirm("この物件を完全に削除します。よろしいですか？")) return;
    startPublish(async () => {
      await deleteAction(initial.id);
    });
  };

  // Autosave on blur — every successful field validation triggers a save.
  // For simplicity: save on Ctrl/Cmd+S.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSaveDraft();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSaveDraft]);

  const currentTitle = watch("title");
  const currentStatus = watch("status");
  // 画面に出す段階（下書き / 公開申請中 / 公開中）。申請中は draft + publishRequestedAt。
  const currentStage = publishStage({
    status: currentStatus,
    publishRequestedAt: watch("publishRequestedAt") ?? null,
  });
  // 申請できる状態か（3DGS以外が揃っているか）。編集中の値をそのまま見るので、
  // 入力すると即座にボタンが有効になる。判定の正本は lib/publish-readiness.ts で、
  // サーバー側 requestPublishAction も同じ関数を使う。
  const requestReadiness = publishReadiness(watch());
  // 状態の表示と運営の「申請メール」は、3DGS が入っていることも条件（2026-09-29 本人指摘
  // 「3DGSがないのに公開申請待ちになっている」）。スタジオ自身の申請ボタンは上の requestReadiness のまま。
  const reviewReady = reviewReadiness(watch()).ready;

  // 運営専用ステップ（3DGS・公開設定）はスタジオに出さない。
  // ⚠ STEPS の並び順がそのまま番号になるので、番号は配列から導出する
  //   （StepCard に直書きすると、ステップを1つ足すたび全部ズレる）。
  const visibleSteps = STEPS.filter((s) => !("admin" in s && s.admin) || isAdmin);
  const stepNo = (id: StepId) => {
    const i = visibleSteps.findIndex((s) => s.id === id);
    return String((i < 0 ? 0 : i) + 1).padStart(2, "0");
  };
  const currentIdx = STEPS.findIndex((s) => s.id === step);
  const progress = ((currentIdx + 1) / STEPS.length) * 100;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSaveDraft();
      }}
      className={`${styles.editor} grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-8`}
    >
      {/* Step navigation */}
      <aside className={`${styles.navigation} lg:sticky lg:top-24 self-start space-y-2`}>
        {/* 申請に必要な残り。どのステップにいても「あと何を埋めればいいか」が見える。
            判定は lib/publish-readiness.ts（申請アクションと同じ関数）。
            以前は申請ボタンを押すまで不足が分からなかった。 */}
        <div
          className={`mb-4 border px-3 py-2.5 ${
            requestReadiness.ready
              ? "border-green-400/40 bg-green-400/[0.06]"
              : "border-amber-400/40 bg-amber-400/[0.06]"
          }`}
        >
          <div className="mono text-[10px] tracking-[0.2em] uppercase opacity-70">
            申請に必要な項目
          </div>
          {requestReadiness.ready ? (
            <div className="text-[12px] text-green-400 mt-1">すべて入力済み</div>
          ) : (
            <>
              <div className="text-[12px] text-amber-400 mt-1">
                あと {requestReadiness.missing.length} 項目
              </div>
              <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted leading-[1.6]">
                {requestReadiness.missing.map((m) => (
                  <li key={m}>・{m}</li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="mono text-[10px] tracking-[0.32em] uppercase opacity-60 mb-3">
          Steps
        </div>
        {visibleSteps.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStep(s.id)}
            className={`block w-full text-left px-3 py-2.5 border transition ${
              step === s.id
                ? "border-accent text-accent bg-[#2a1f10]"
                : "border-line text-muted hover:text-ink hover:border-ink"
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="mono text-[10px] opacity-60">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="text-[13px]">{s.label}</span>
            </div>
          </button>
        ))}

      </aside>

      {/* Form pane */}
      <div className="min-w-0">
        {/* Sticky header（公開URL も同じ枠に統合） */}
        <div className={`${styles.toolbar} sticky top-[calc(var(--header-h)/var(--z))] z-20 -mx-2 px-2 py-2.5 bg-bg/95 backdrop-blur border-b border-line mb-5 space-y-2`}>
          <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <StatusPill status={currentStatus} stage={currentStage} ready={reviewReady} />
            {/* 編集画面の見出しは小さく1行で（2026-09-20 本人指摘「このスペース無駄」）。共通の ui-page-title は 42〜60px あり、
                追従ツールバーの中では上に大きな空きができ、入力欄が下へ押し出されていた。 */}
            <h1 className="min-w-0 truncate text-[19px] lg:text-[22px] font-bold leading-tight" title={currentTitle || undefined}>
              {currentTitle || "(無題)"}
            </h1>
          </div>
          <div className={`${styles.actions} flex items-center gap-2`}>
            {/* mounted 前は空文字（SSR/初回クライアントとも同一）。マウント後に
                ローカル(JST)時刻を出す。savedAt/updatedAt は共にローカル整形のため
                SSR(UTC)と食い違い hydration mismatch を起こすので mounted でゲート。 */}
            {mounted && (savedAt || watch("updatedAt")) && (
              <span className="mono text-[10px] tracking-[0.2em] uppercase opacity-50">
                {savedAt
                  ? // ISO 文字列を slice すると UTC 時刻になり日本では9時間ズレる。
                    // 必ずローカル（JST）で整形する。
                    `Saved ${new Date(savedAt).toLocaleTimeString("ja-JP", { hour12: false })}`
                  : (() => {
                      const s = fmtLocalDateTime(watch("updatedAt"));
                      return s ? `Updated ${s}` : "";
                    })()
                }
              </span>
            )}
            {/* スクロール位置に関わらず常にアクセスできるページ全体プレビュー。
                このヘッダーは sticky（top-16）なので、ここに置けば下方向へ
                スクロールしても押せる。中身はパンくずの「プレビュー ↗」と
                同じ /admin/properties/[id]/preview（物件詳細ページの全体プレビュー）。
                以前ここにあった「3DGSプレビュー」（3DGSキャプチャのオーバーレイを
                開くボタン）は不要になったため撤去した。 */}
            <Link
              href={`/admin/properties/${initial.id}/preview`}
              target="_blank"
              className="px-4 py-2 mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent hover:bg-accent hover:text-bg transition"
            >
              プレビュー ↗
            </Link>
            <button
              type="submit"
              disabled={saving || publishing}
              className="px-4 py-2 mono text-[10px] tracking-[0.22em] uppercase border border-line hover:border-ink transition disabled:opacity-50"
            >
              {saving ? "保存中…" : "下書き保存 (⌘S)"}
            </button>
            {currentStatus === "published" ? (
              <button
                type="button"
                onClick={onUnpublish}
                disabled={publishing}
                className="px-4 py-2 mono text-[10px] tracking-[0.22em] uppercase border border-line hover:border-ink transition disabled:opacity-50"
              >
                公開を停止
              </button>
            ) : (
              <>
                {/* 運営の導線は 下書き→公開申請→公開（2026-09-20）。下書きのうちは「公開申請へ」で
                    公開設定ステップ（確認メールの宛先・オプションがある）へ案内し、申請中になって
                    初めて「公開する」を主ボタンにする。申請を経ない直接公開は公開設定ステップ内に残した。 */}
                {isAdmin && currentStage === "review" && (
                  <button
                    type="button"
                    onClick={onPublish}
                    disabled={publishing}
                    className="px-5 py-2 mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent hover:bg-accent hover:text-bg transition disabled:opacity-50"
                  >
                    {publishing ? "処理中…" : "公開する"}
                  </button>
                )}
                {isAdmin && currentStage !== "review" && (
                  <button
                    type="button"
                    onClick={() => {
                      setStep("publish");
                      window.scrollTo({ top: 0 });
                    }}
                    disabled={publishing}
                    className="px-5 py-2 mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent hover:bg-accent hover:text-bg transition disabled:opacity-50"
                  >
                    公開申請へ
                  </button>
                )}
                {!isAdmin && (
                  /* ⚠ ここでは申請を確定させない。掲載依頼フォームへ送り、
                     フォーム送信をもって申請確定とする（contact-actions.ts が
                     propertyId を受けて requestPublishAction を呼ぶ）。
                     理由: スキャンの希望日と当日の連絡先はこの画面に無く、
                     ボタン1つで申請させると運営が別途メールで聞き直すことになる。
                     また「押しただけで申請したつもり」の取りこぼしも防げる。 */
                  // ⚠ 3DGS以外が揃うまで申請させない。未入力のまま申請されると
                  //    運営は撮影前に不足項目を1件ずつ聞くことになり申請の意味が消える。
                  //    サーバー側 requestPublishAction も同じ publishReadiness で弾く（二重防御）。
                  requestReadiness.ready ? (
                    <Link
                      href={`/contact/listing?property=${encodeURIComponent(initial.id)}`}
                      className="mono text-[11px] tracking-[0.2em] uppercase border border-accent text-accent px-5 py-2.5 hover:bg-accent hover:text-bg transition inline-block"
                    >
                      公開を申請
                    </Link>
                  ) : (
                    // ⚠ 不足項目の一覧は左サイドバーの「申請に必要な項目」に常時出ている
                    //   ので、ここで同じ文をもう一段出すと2重表示になり、可変長のテキストが
                    //   sticky ヘッダーの下（公開URL行）に重なって読めなくなる（実機で確認）。
                    //   ここではボタンを disabled にして title 属性で要約だけ持たせる。
                    <span
                      aria-disabled="true"
                      title={`未入力: ${requestReadiness.missing.join("、")}`}
                      className="mono text-[11px] tracking-[0.2em] uppercase border border-line text-muted px-5 py-2.5 inline-block cursor-not-allowed"
                    >
                      公開を申請
                    </span>
                  )
                )}
              </>
            )}
          </div>
          </div>

          {/* 公開URL（スラッグ）— 独立パネルではなくこの枠の2行目に統合 */}
          <div className="pt-3 border-t border-line">
            <SlugEditor
              id={initial.id}
              status={currentStatus}
              embedded
              isAdmin={isAdmin}
              urlConfirmedAt={watch("urlConfirmedAt")}
              onConfirmed={(confirmedAt) =>
                setValue("urlConfirmedAt", confirmedAt, { shouldDirty: true, shouldValidate: true })
              }
            />
          </div>

          {/* ⚠ 物件⇄アカウントの紐付けパネルはここ(sticky ヘッダー)から
              「基本情報」ステップ内へ移した（2026-08-13）。常時ヘッダーに
              居座って 200px 以上を占め、スクロールしても本文が読めなかったため。 */}
        </div>

        {/* Progress bar */}
        <div className="h-px bg-line mb-6 relative overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 bg-accent transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>

        {saveError && (
          <div className="mb-6 border border-red-500 bg-[#1a0a0a] p-4">
            <div className="mono text-[10px] tracking-[0.28em] uppercase text-red-400 mb-2">
              ⚠ 下書き保存に失敗しました
            </div>
            <div className="text-[12px] text-muted leading-[1.7]">
              {saveError}
            </div>
          </div>
        )}

        {publishError && (
          <div className="mb-6 border border-accent bg-[#1a0c00] p-4">
            <div className="mono text-[10px] tracking-[0.28em] uppercase text-accent mb-2">
              ⚠ 公開できません
            </div>
            <div className="text-[12px] text-muted leading-[1.7]">
              {publishError}
            </div>
          </div>
        )}

        {/* Step content */}
        <section className="space-y-6">
          {step === "basic" && (
            <StepCard
              n={stepNo("basic")}
              title="基本情報"
              desc="検索結果とカードに出る情報です。"
            >
              <Field label="物件名" error={formState.errors.title?.message} required>
                <textarea
                  rows={2}
                  {...register("title")}
                  className={inputClass}
                  placeholder="例: Setagaya Cyc Studio｜白ホリ大スパン"
                />
              </Field>
              {showEn && (
                <Field label="物件名（英語・EN版で表示／未記入でOK）" error={formState.errors.titleEn?.message} hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                  <textarea
                    rows={2}
                    {...register("titleEn")}
                    className={inputClass}
                    placeholder="e.g. Setagaya Cyc Studio — Large-span Cyclorama（空欄なら日本語名をそのまま表示）"
                  />
                </Field>
              )}

              <div className="grid md:grid-cols-2 gap-5">
                <Field label="カテゴリ" required>
                  <select {...register("category")} className={inputClass}>
                    {PROPERTY_CATEGORIES.map((c) => (
                      <option key={c} value={c} className="bg-bg">
                        {CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="スタジオ種類"
                  hint="一覧から選択。無ければ「その他（自由入力）」"
                >
                  <SuggestSelect
                    value={watch("studioType") || ""}
                    onChange={(v) =>
                      setValue("studioType", v, { shouldDirty: true })
                    }
                    options={STUDIO_TYPE_SUGGESTIONS}
                    placeholder="スタジオ種類を入力"
                  />
                </Field>
              </div>


              <div className="flex items-center justify-between gap-3">
                <div className="mono text-[10px] tracking-[0.18em] uppercase opacity-60">
                  エリア / 座標
                </div>
                <button
                  type="button"
                  disabled={aiLocationLoading}
                  onClick={async () => {
                    setAiLocationError(null);
                    setAiLocationLoading(true);
                    try {
                      const d = getValues();
                      const res = await fetch("/api/admin/suggest-location", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          title: d.title,
                          category: d.category,
                          studioType: d.studioType,
                          prefecture: d.prefecture,
                          city: d.city,
                          area: d.area,
                          contactWebsite: d.contactWebsite,
                        }),
                      });
                      const data = (await res.json()) as {
                        prefecture?: string;
                        city?: string;
                        area?: string;
                        coords?: { lat: number; lng: number };
                        error?: string;
                      };
                      if (!res.ok || !data.coords) {
                        setAiLocationError(data.error || "検索に失敗しました");
                        return;
                      }
                      if (data.prefecture) setValue("prefecture", data.prefecture, { shouldDirty: true });
                      if (data.city) setValue("city", data.city, { shouldDirty: true });
                      if (data.area) setValue("area", data.area, { shouldDirty: true });
                      setValue("coords", data.coords, { shouldDirty: true, shouldValidate: true });
                      triggerAutoSave();
                    } catch {
                      setAiLocationError("通信エラーが発生しました");
                    } finally {
                      setAiLocationLoading(false);
                    }
                  }}
                  className="mono text-[10px] tracking-[0.22em] uppercase border border-accent/50 text-accent px-3 py-1 hover:bg-accent hover:text-bg transition disabled:opacity-40 disabled:cursor-wait"
                >
                  {aiLocationLoading ? "検索中…" : "✦ 物件名からAIで検索"}
                </button>
              </div>
              {aiLocationError && (
                <p className="text-[12px] text-red-400 -mt-3">{aiLocationError}</p>
              )}

              <div className="grid md:grid-cols-3 gap-5">
                <Field label="エリア" error={formState.errors.area?.message} required>
                  <SuggestSelect
                    value={watch("area") || ""}
                    onChange={(v) => setValue("area", v, { shouldDirty: true })}
                    options={AREA_SUGGESTIONS}
                    placeholder="エリアを入力"
                  />
                </Field>
                <Field label="都道府県" required>
                  <input type="text" {...register("prefecture")} className={inputClass} />
                </Field>
                <Field label="市区町村" required>
                  <input type="text" {...register("city")} className={inputClass} />
                </Field>
              </div>
              {showEn && (
                <Field label="市区町村（英語・EN版で表示／未記入でOK）" hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                  <input
                    type="text"
                    {...register("cityEn")}
                    className={inputClass}
                    placeholder="e.g. Tsurumi, Yokohama（空欄なら日本語をそのまま表示。都道府県は自動でローマ字化）"
                  />
                </Field>
              )}

              <Field
                label="座標 (lat, lng) — 地図ピンと距離計算に使用"
                hint="上の「物件名からAIで検索」で自動取得できます。または下の欄に「日本の住所」「Google Maps の URL」「座標」のいずれかを貼り、解析でピン位置を取得。空欄でも下書き OK、公開時は地図に出ません。"
              >
                <CoordsInput
                  value={watch("coords")}
                  onChange={(c) =>
                    setValue("coords", c, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
              </Field>

              <Field
                label="サマリー (一覧カードに出る短文)"
                error={formState.errors.summary?.message}
                required
              >
                <textarea
                  rows={3}
                  {...register("summary")}
                  className={inputClass}
                  placeholder="例: 天井高 5.4m、25m スパンの白ホリ。CM・MV 撮影で実績多数。"
                />
              </Field>
              {showEn && (
                <Field label="サマリー（英語・EN版で表示／未記入でOK）" error={formState.errors.summaryEn?.message} hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                  <textarea
                    rows={3}
                    {...register("summaryEn")}
                    className={inputClass}
                    placeholder="e.g. 5.4m ceilings, 25m-span cyclorama. Proven track record for commercials & music videos.（空欄なら日本語をそのまま表示）"
                  />
                  <button
                    type="button"
                    disabled={aiSummaryLoading}
                    onClick={async () => {
                      setAiSummaryLoading(true);
                      try {
                        const d = getValues();
                        const res = await fetch("/api/admin/suggest-summary", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            title: d.title,
                            category: d.category,
                            studioType: d.studioType,
                            prefecture: d.prefecture,
                            city: d.city,
                            area: d.area,
                            contactWebsite: d.contactWebsite,
                            description: d.description,
                            capacity: d.capacity,
                            floorAreaSqm: d.floorAreaSqm,
                            ceilingHeightM: d.ceilingHeightM,
                            hasNaturalLight: d.hasNaturalLight,
                            parking: d.parking,
                            loadingDock: d.loadingDock,
                            powerVoltage: d.powerVoltage,
                            tags: Array.isArray(d.tags) ? d.tags : [],
                          }),
                        });
                        const data = (await res.json()) as {
                          summary?: string;
                          error?: string;
                        };
                        if (!res.ok || !data.summary) {
                          alert(data.error || "サマリー生成に失敗しました");
                          return;
                        }
                        setValue("summary", data.summary, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        triggerAutoSave();
                      } catch {
                        alert("通信エラーが発生しました");
                      } finally {
                        setAiSummaryLoading(false);
                      }
                    }}
                    className="mt-2 mono text-[10px] tracking-[0.22em] uppercase border border-accent/50 text-accent px-3 py-1 hover:bg-accent hover:text-bg transition disabled:opacity-40 disabled:cursor-wait"
                  >
                    {aiSummaryLoading ? "生成中…" : "✦ AIでサマリー生成"}
                  </button>
                </Field>
              )}

              {watch("permitRequired") && (
                <div className="border-t border-line pt-4 mt-4">
                  <div className="mono text-[10px] tracking-[0.28em] uppercase text-accent/80">
                    ● 施設所有者への問い合わせ不要（道路使用許可等が必要な公共スポットとして扱われます）
                  </div>
                  <p className="text-[11px] text-muted mt-1.5">
                    「許可・注意事項」は STEP 02（仕様・設備）に移動しました。
                    通常の時間貸しに戻すには、上の料金欄で「時間貸し」を選び直してください。
                  </p>
                </div>
              )}

              {/* ── 連絡先 ── */}
              <div className="border-t border-line pt-5 mt-4">
                <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60 mb-3">
                  スタジオ連絡先
                  {watch("permitRequired") && (
                    <span className="normal-case tracking-normal opacity-60">
                      {" "}（任意。公共スポットのため空欄でも公開できます）
                    </span>
                  )}
                </div>
                <div className="grid md:grid-cols-3 gap-5">
                  <Field label="HP / ウェブサイト" hint="https:// から入力">
                    <input
                      type="url"
                      {...register("contactWebsite")}
                      className={inputClass}
                      placeholder="https://example.com"
                    />
                  </Field>
                  <Field label="電話番号">
                    <input
                      type="tel"
                      {...register("contactPhone")}
                      className={inputClass}
                      placeholder="03-1234-5678"
                    />
                  </Field>
                  <Field
                    label="メールアドレス"
                    hint="問い合わせフォームの送信先（先方へ直接転送）"
                  >
                    <input
                      type="email"
                      {...register("contactEmail")}
                      className={inputClass}
                      placeholder="studio@example.com"
                    />
                  </Field>
                </div>
              </div>

              {/* ── 物件⇄アカウントの紐付け（社内運用・admin専用）──
                  以前は独立パネルとして sticky ヘッダーに常駐していたが、
                  基本情報の一部なのでこのステップへ統合した（2026-08-13）。
                  studio 側には見せる情報ではないので isAdmin のときだけ描画する。 */}
              {isAdmin && (
                <div className="border-t border-line pt-5 mt-4">
                  <PropertyOwnerPanel propertyId={initial.id} />
                </div>
              )}
            </StepCard>
          )}

          {step === "specs" && (
            <StepCard n={stepNo("specs")} title="仕様・設備" desc="広さ・電源・設備と、検索でヒットしやすくなる特徴タグです。">
              {watch("priceType") !== "hourly" ? (
                <div className="border border-accent/40 bg-accent/5 px-4 py-4 space-y-4">
                  <div className="mono text-[10px] tracking-[0.28em] uppercase text-accent/80">
                    撮影許可 情報（レンタルスタジオ向け仕様は非表示中）
                  </div>
                  <p className="text-[11px] text-muted">
                    料金が「時間貸し」以外（撮影許可・無料）のため、天井高・電源仕様
                    などスタジオ向けの項目は非表示にしています。代わりに許可申請に関する情報を入力してください。
                  </p>
                  <Field
                    label="許可の種類"
                    hint="表示文言に使われます（例:「公園使用許可の申請が必要です」）。空なら「撮影許可」。"
                  >
                    <input
                      type="text"
                      list="permit-type-options"
                      {...register("permitType")}
                      className={inputClass}
                      placeholder="例: 道路使用許可"
                    />
                    <datalist id="permit-type-options">
                      <option value="道路使用許可" />
                      <option value="公園使用許可" />
                      <option value="施設利用許可" />
                      <option value="撮影許可" />
                    </datalist>
                  </Field>
                  <Field
                    label="許可・注意事項"
                    hint="例: スクランブル交差点など。道路使用許可の申請先・条件・注意点を記入"
                  >
                    <textarea
                      {...register("permitNotes")}
                      className={`${inputClass} resize-y min-h-[120px]`}
                      rows={5}
                      maxLength={1000}
                      placeholder="例: 撮影には所轄警察署への道路使用許可申請が必要です。申請先・必要日数・当日の交通規制・保険加入の要否などを記入してください。"
                    />
                  </Field>
                  {showEn && (
                    <Field
                      label="許可・注意事項（英語・EN版で表示／未記入でOK）"
                      hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。"
                    >
                      <textarea
                        {...register("permitNotesEn")}
                        className={`${inputClass} resize-y min-h-[120px]`}
                        rows={5}
                        maxLength={2000}
                        placeholder="e.g. Filming requires a road-use permit application from the local police station..."
                      />
                    </Field>
                  )}
                  {/* 設備（近くの駐車場・トイレ・喫煙所など）は屋外の許可物件でも入力できるようにする */}
                  <AmenityToggles register={register} />
                </div>
              ) : (
                <>
                  <div className="grid md:grid-cols-3 gap-5">
                    <Field
                      label="天井高 (m)"
                      hint={
                        watch("category") === "outdoor"
                          ? "屋外のため対象外（自動で「—」表示）"
                          : undefined
                      }
                    >
                      {watch("category") === "outdoor" ? (
                        <input
                          type="text"
                          disabled
                          value="— 屋外のため対象外"
                          className={inputClass + " opacity-60 cursor-not-allowed"}
                        />
                      ) : (
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          {...register("ceilingHeightM", { valueAsNumber: true })}
                          className={inputClass}
                        />
                      )}
                    </Field>
                    <Field label="収容の表記" hint="人数で言えない時だけ（例: 利用施設による）。人数が入っていれば人数を出す。">
                      <input type="text" maxLength={40} {...register("capacityNote")} className={inputClass} placeholder="利用施設による" />
                    </Field>
                  </div>

                  <Field
                    label="電源仕様"
                    hint="下のボタンで素早く入力。屋外・電源不可の場合は「なし」。"
                  >
                    <input
                      type="text"
                      {...register("powerVoltage")}
                      className={inputClass}
                      placeholder="100V 30A など"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {POWER_PRESETS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() =>
                            setValue("powerVoltage", p, { shouldDirty: true })
                          }
                          className="mono text-[10px] tracking-[0.1em] border border-line px-2.5 py-1 hover:border-accent hover:text-accent transition"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </Field>

                  <AmenityToggles register={register} />

                  <Field
                    label="駐車可能台数 (台)"
                    hint="駐車場が利用可能な場合の台数。0 = 未設定（詳細ページに出しません）。"
                  >
                    <input
                      type="number"
                      min={0}
                      {...register("parkingCapacity", { valueAsNumber: true })}
                      className={inputClass}
                      placeholder="例: 5"
                    />
                  </Field>
                </>
              )}

              {/* 住所・最寄り駅（料金形態に関わらず入力可。詳細ページ SPECS に表示） */}
              <div className="grid md:grid-cols-2 gap-5">
                <Field label="住所" hint="番地まで（任意）。詳細ページの SPECS に表示されます。">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      {...register("address")}
                      className={`${inputClass} flex-1`}
                      placeholder="例: 東京都江東区有明2-9-2"
                    />
                    {/* ⚠ 「基本情報」ステップの座標入力(coords)が既に埋まっている前提。
                        座標→住所は Nominatim reverse（@/lib/geocode）で取得するので、
                        座標が未入力だとボタンを出しても失敗するだけ→非表示にする。 */}
                    {watch("coords") && (
                      <button
                        type="button"
                        disabled={addrLoading}
                        onClick={async () => {
                          const c = getValues("coords");
                          if (!c) return;
                          setAddrLoading(true);
                          setAddrError(null);
                          try {
                            const res = await fetch("/api/admin/reverse-geocode", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ lat: c.lat, lng: c.lng }),
                            });
                            const data = (await res.json()) as { address?: string; error?: string };
                            if (!res.ok || !data.address) {
                              setAddrError(data.error || "住所を取得できませんでした");
                              return;
                            }
                            setValue("address", data.address, { shouldDirty: true, shouldValidate: true });
                            triggerAutoSave();
                          } catch {
                            setAddrError("通信エラーが発生しました");
                          } finally {
                            setAddrLoading(false);
                          }
                        }}
                        className="shrink-0 mono text-[10px] tracking-[0.18em] uppercase border border-accent/50 text-accent px-3 py-2 hover:bg-accent hover:text-bg transition disabled:opacity-40 disabled:cursor-wait whitespace-nowrap"
                      >
                        {addrLoading ? "取得中…" : "座標から取得"}
                      </button>
                    )}
                  </div>
                  {addrError && (
                    <div className="mt-1.5 text-[11px] text-red-400">{addrError}</div>
                  )}
                </Field>
                <Field label="最寄り駅" hint="路線・駅名・徒歩分など（任意）。">
                  <input
                    type="text"
                    {...register("nearestStation")}
                    className={inputClass}
                    placeholder="例: ゆりかもめ 有明駅 徒歩3分"
                  />
                </Field>
              </div>
              <div className="grid md:grid-cols-2 gap-5">
                {showEn && (
                  <Field label="住所（英語・EN版で表示／未記入でOK）" hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                    <input
                      type="text"
                      {...register("addressEn")}
                      className={inputClass}
                      placeholder="e.g. 2-9-2 Ariake, Koto-ku, Tokyo（空欄なら日本語をそのまま表示）"
                    />
                  </Field>
                )}
                {showEn && (
                  <Field label="最寄り駅（英語・EN版で表示／未記入でOK）" hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                    <input
                      type="text"
                      {...register("nearestStationEn")}
                      className={inputClass}
                      placeholder="e.g. Yurikamome Ariake Sta., 3 min walk（空欄なら日本語をそのまま表示）"
                    />
                  </Field>
                )}
              </div>

              {/* ⚠ 旧「特徴・タグ」ステップをこのステップへ統合した名残で、
                  見出しが「特徴・タグ」＋「実績・特徴」と2枚続き、上の1枚が
                  中身の無い空見出しに見えていた（2026-08-13 修正）。
                  中身は元から下の実績・特徴〜タグなので、見出しは1枚に統合し、
                  区切り線だけ残す。 */}
              <div className="border-t border-line pt-6 mt-8">
                <SectionHead title="実績・特徴・タグ" hint="「どんな画が撮れるか」が伝わる情報です。検索でヒットしやすくなるので、埋めるほど見つけてもらえます。" />
              </div>
              <Field label="撮影実績" hint="例: MV／映画／ドラマ／CM">
                <input type="text" {...register("shootingHistory")} className={inputClass} placeholder="例: MV／映画／ドラマ／CM" />
              </Field>
              <Field label="撮影できるシーン・空間" hint="複数行可。例: 教室、屋上、図書館、ホール、中庭円形ステージ">
                <textarea {...register("availableScenes")} className={`${inputClass} resize-y min-h-[70px]`} rows={3} maxLength={500} placeholder="例: 教室、屋上、図書館、ホール、中庭円形ステージ" />
              </Field>
              <div className="grid md:grid-cols-3 gap-5">
                <Field label="内装・素材" hint="床/壁の素材・色">
                  <input type="text" {...register("interiorNotes")} className={inputClass} placeholder="例: 木床・白壁" />
                </Field>
                <Field label="自然光の方角" hint="例: 南向き大窓、午前順光">
                  <input type="text" {...register("lightDirection")} className={inputClass} placeholder="例: 南向き大窓" />
                </Field>
                <Field label="周辺環境" hint="例: 湾岸の再開発エリア">
                  <input type="text" {...register("surroundings")} className={inputClass} placeholder="例: 湾岸の再開発エリア" />
                </Field>
              </div>

              <Field
                label="タグ"
                hint="Enter で確定、× で削除。検索キーワードに使われます。"
              >
                <TagsEditor
                  values={watch("tags")}
                  onAdd={(v) => tagsArray.append(v as never)}
                  onRemove={(i) => tagsArray.remove(i)}
                />
                <button
                  type="button"
                  disabled={aiTagsLoading}
                  onClick={async () => {
                    setAiTagsLoading(true);
                    try {
                      const d = getValues();
                      const res = await fetch("/api/admin/suggest-tags", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          title: d.title,
                          category: d.category,
                          studioType: d.studioType,
                          prefecture: d.prefecture,
                          city: d.city,
                          area: d.area,
                          contactWebsite: d.contactWebsite,
                          description: d.description,
                          capacity: d.capacity,
                          floorAreaSqm: d.floorAreaSqm,
                          ceilingHeightM: d.ceilingHeightM,
                          hasNaturalLight: d.hasNaturalLight,
                          parking: d.parking,
                          loadingDock: d.loadingDock,
                          powerVoltage: d.powerVoltage,
                          existingTags: Array.isArray(d.tags) ? d.tags : [],
                        }),
                      });
                      const data = (await res.json()) as {
                        tags?: string[];
                        source?: "ai" | "heuristic";
                        error?: string;
                      };
                      if (!res.ok || !data.tags) {
                        alert(data.error || "タグ生成に失敗しました");
                        return;
                      }
                      const existing = new Set(
                        (Array.isArray(d.tags) ? d.tags : []).map((t) => String(t).trim()),
                      );
                      const fresh = data.tags.filter((t) => t && !existing.has(t));
                      setAiTagsNote(
                        data.source === "ai"
                          ? "✓ 公式サイト＋ネット検索から生成しました"
                          : "※ APIキー未設定のため簡易生成（ネット検索なし）。本番はキー投入でHP＋検索から割り出します。",
                      );
                      if (!fresh.length) {
                        return;
                      }
                      for (const t of fresh) tagsArray.append(t as never);
                      triggerAutoSave();
                    } catch {
                      alert("通信エラーが発生しました");
                    } finally {
                      setAiTagsLoading(false);
                    }
                  }}
                  className="mt-2 mono text-[10px] tracking-[0.22em] uppercase border border-accent/50 text-accent px-3 py-1 hover:bg-accent hover:text-bg transition disabled:opacity-40 disabled:cursor-wait"
                >
                  {aiTagsLoading ? "検索中…" : "✦ AIでタグ自動生成（HP＋ネット検索）"}
                </button>
                {aiTagsNote && (
                  <div className="mt-1.5 text-[11px] text-muted">{aiTagsNote}</div>
                )}
              </Field>
            </StepCard>
          )}

          {step === "terms" && (
            <StepCard n={stepNo("terms")} title="利用条件" desc="撮影できる日・時間、守っていただくルール、物件の紹介文です。">
              {/* ── アクセス・利用条件 ── */}
              <SectionHead title="アクセス・利用条件" hint="いつ・どこで撮影できるか。検索の絞り込みにも使われます。" />
              <div className="grid md:grid-cols-3 gap-5">
                <Field label="利用可能時間（補足）" hint="例: 24時間可（要相談）">
                  <input type="text" {...register("availableHours")} className={inputClass} placeholder="例: 24時間可（要相談）" />
                </Field>
                <Field label="撮影可能日" hint="例: 平日／土日祝（要相談）">
                  <input type="text" {...register("availableDays")} className={inputClass} placeholder="例: 平日／土日祝" />
                </Field>
                <Field label="申込期限（リードタイム）" hint="例: 1週間前">
                  <input type="text" {...register("bookingDeadline")} className={inputClass} placeholder="例: 1週間前" />
                </Field>
              </div>

              <div className="grid md:grid-cols-3 gap-5">
                <Field
                  label="利用可能な時間帯"
                  hint="開始〜終了を指定（例: 10時〜19時）。上の「利用可能時間（補足）」の自由記述とは別に、検索での絞り込みに使われます。分単位の予約は無いため時間単位のみです。"
                >
                  <div className="flex items-center gap-2.5 pt-1">
                    <select
                      {...register("customHoursStart")}
                      className="border border-line rounded-md px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">--</option>
                      {HOUR_OPTIONS.map((h) => (
                        <option key={h} value={`${h}:00`}>{h}時</option>
                      ))}
                    </select>
                    <span className="text-[12.5px] text-ink/50">〜</span>
                    <select
                      {...register("customHoursEnd")}
                      className="border border-line rounded-md px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">--</option>
                      {HOUR_OPTIONS.map((h) => (
                        <option key={h} value={`${h}:00`}>{h}時</option>
                      ))}
                    </select>
                    {(watch("customHoursStart") || watch("customHoursEnd")) && (
                      <button
                        type="button"
                        onClick={() => {
                          setValue("customHoursStart", "", { shouldDirty: true });
                          setValue("customHoursEnd", "", { shouldDirty: true });
                        }}
                        className="text-[11px] text-muted hover:text-ink underline"
                      >
                        クリア
                      </button>
                    )}
                  </div>
                </Field>
              </div>

              {/* ── ルール・規程 ── */}
              <SectionHead title="ルール・規程" hint="トラブルを防ぐための取り決め。空欄でも掲載できます。" />
              <div className="grid md:grid-cols-2 gap-5">
                <Field label="禁止事項" hint="複数行可">
                  <textarea {...register("prohibitedItems")} className={`${inputClass} resize-y min-h-[70px]`} rows={3} maxLength={1000} placeholder="例: 火気使用禁止／生活音より大きな音出し禁止" />
                </Field>
                <Field label="キャンセルポリシー" hint="複数行可">
                  <textarea {...register("cancellationPolicy")} className={`${inputClass} resize-y min-h-[70px]`} rows={3} maxLength={1000} placeholder="例: 7日前まで無料／前日50%／当日100%" />
                </Field>
              </div>
              <div className="grid md:grid-cols-2 gap-5">
                <Toggle label="保険加入 必須" register={register("insuranceRequired")} />
                <Toggle label="立ち会い 必須" register={register("attendanceRequired")} />
              </div>
              <div className="border-t border-line pt-6 mt-8">
                <SectionHead title="紹介文" hint="物件の紹介文です。" />
              </div>
              <Field label="本文" hint="概要＝フレーバーテキスト（雰囲気・特徴・撮れる画）。仕様欄と同じ情報（アクセス・寸法・時間・料金・設備）は重複するので書かない。1文ごとに改行して表示される。ルール: docs/property-overview-copy-rules-2026-09-19.md">
                <textarea
                  rows={14}
                  {...register("description")}
                  className={inputClass + " font-sans leading-[1.85]"}
                  placeholder="この場所の空気感・見どころを、公式サイトの紹介文をもとに3〜6文で。駅からの分数・広さ・天井高・営業時間・料金・駐車場は「仕様」に出るので書かない。"
                />
              </Field>
              {showEn && (
                <Field label="本文（英語・EN版で表示／未記入でOK）" hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                  <textarea
                    rows={10}
                    {...register("descriptionEn")}
                    className={inputClass + " font-sans leading-[1.85]"}
                    placeholder="English description shown on the /en version.（空欄なら日本語をそのまま表示）"
                  />
                  <div className="flex items-center justify-between mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const d = getValues();
                        const draft = generateDescriptionDraft(d);
                        if (draft) {
                          setValue("description", draft, { shouldDirty: true });
                        }
                      }}
                      className="mono text-[10px] tracking-[0.22em] uppercase border border-accent/50 text-accent px-3 py-1 hover:bg-accent hover:text-bg transition"
                    >
                      ✦ AI下書き生成
                    </button>
                    <div className="mono text-[10px] opacity-50">
                      {watch("description")?.length ?? 0} / 4000
                    </div>
                  </div>
                </Field>
              )}

              <div className="border border-dashed border-line p-5">
                <div className="mono text-[10px] tracking-[0.28em] uppercase text-accent mb-2">
                  ● 入れ込み編集
                </div>
                <p className="text-[12px] text-muted leading-[1.85] mb-3">
                  見出し・本文・画像・ギャラリー・3DGS を並べた
                  <strong className="text-ink">スタジオ紹介ページ</strong>を組み立てられます。
                  設定すると、物件詳細はこの構成で表示されます（未設定なら上記の本文＋標準レイアウト）。
                </p>
                <a
                  href={`/admin/properties/${initial.id}/page`}
                  className="inline-block mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent px-4 py-2 hover:bg-accent hover:text-bg transition"
                >
                  スタジオページビルダーを開く →
                </a>
              </div>
            </StepCard>
          )}

          {step === "pricing" && (
            <StepCard n={stepNo("pricing")} title="料金" desc="貸し出しの料金と、別途かかる費用です。">
                <Field
                  label={
                    watch("priceType") === "flat"
                      ? "撮影許可費用 (¥)"
                      : watch("priceType") === "free"
                        ? "料金（無料のため入力不要）"
                        : "時間料金 (¥/hr)"
                  }
                  error={formState.errors.hourlyPrice?.message}
                  hint={
                    watch("priceType") === "flat"
                      ? watch("hourlyPrice") > 0
                        ? "時間に関わらず一定の金額（例: 道路使用許可の実費相当）"
                        : "0 のままだと金額を出さず「道路使用許可の申請が必要です」と表示されます（無料という意味にはなりません）"
                      : watch("priceType") === "free"
                        ? "「料金の性質」で無料を選択中のため 0 のままで構いません"
                        : undefined
                  }
                  required={watch("priceType") === "hourly"}
                >
                  <div className="flex gap-2">
                    <select
                      value={watch("priceType") || "hourly"}
                      onChange={(e) => {
                        const v = e.target.value as "hourly" | "flat" | "free";
                        setValue("priceType", v, { shouldDirty: true });
                        // 撮影許可/無料は「施設所有者への通常の問い合わせ先が無い
                        // 公共スポット」を前提にした料金モードなので、選ぶだけで
                        // permitRequired も連動させる（Step02 の仕様欄も切り替わる）。
                        setValue("permitRequired", v !== "hourly", { shouldDirty: true });
                        triggerAutoSave();
                      }}
                      className={`${inputClass.replace("w-full ", "")} shrink-0 w-[9.5rem]`}
                    >
                      {(["hourly", "flat", "free"] as const).map((t) => (
                        <option key={t} value={t} className="bg-bg">
                          {t === "hourly" ? "時間貸し" : t === "flat" ? "撮影許可" : "無料"}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      disabled={watch("priceType") === "free"}
                      placeholder={watch("priceType") === "free" ? "" : "金額を入力"}
                      {...register("hourlyPrice", { valueAsNumber: true })}
                      className={`${inputClass} flex-1 min-w-[7rem] disabled:opacity-40 disabled:cursor-not-allowed`}
                    />
                  </div>
                </Field>
              <Field
                label="日料金 (¥/day)"
                hint="日貸しを行う場合のみ入力。0 のままだと「日貸し非対応」扱い。"
                error={formState.errors.dailyPrice?.message}
              >
                <input
                  type="number"
                  min={0}
                  step={5000}
                  {...register("dailyPrice", { valueAsNumber: true })}
                  className={inputClass}
                  placeholder="0 = 日貸しなし"
                />
              </Field>
              {/* ── 料金の内訳 ── */}
              <SectionHead title="料金の内訳" hint="上の料金に含まれないもの・条件つきのものをここに。" />
              <div className="grid md:grid-cols-2 gap-5">
                <Field label="最低利用時間 (h)" hint="0 = 設定なし">
                  <input type="number" min={0} {...register("minUsageHours", { valueAsNumber: true })} className={inputClass} placeholder="例: 2" />
                </Field>
                <Field label="ロケハン費" hint="例: 1.5hまで無料">
                  <input type="text" {...register("scoutingFee")} className={inputClass} placeholder="例: 1.5hまで無料" />
                </Field>
              </div>
              {/* ── 用途別料金・割増（物件ページの料金シミュレーションに使う。2026-09-20）── */}
              <Field label="用途別の時間料金" hint="スチール／ムービーなど用途で料金が違う場合だけ。空なら上の時間料金を使います。">
                <div className="space-y-2">
                  {ratePlansArray.fields.map((f, idx) => (
                    <div key={f.id} className="grid grid-cols-[1fr_130px_90px_auto] gap-2 items-center">
                      <input type="text" {...register(`ratePlans.${idx}.label`)} className={inputClass} placeholder="例: スチール" maxLength={40} />
                      <input type="number" min={0} {...register(`ratePlans.${idx}.hourlyPrice`, { valueAsNumber: true })} className={inputClass} placeholder="円 / 時間" />
                      <input type="number" min={0} {...register(`ratePlans.${idx}.minHours`, { valueAsNumber: true })} className={inputClass} placeholder="最低h" />
                      <button type="button" onClick={() => ratePlansArray.remove(idx)} className="mono text-[10px] text-muted hover:text-red-500 px-2">削除</button>
                    </div>
                  ))}
                  {ratePlansArray.fields.length < 6 && (
                    <button type="button" onClick={() => ratePlansArray.append({ label: "", labelEn: "", hourlyPrice: 0, minHours: 0 })} className="mono text-[10px] tracking-[0.2em] uppercase border border-accent text-accent px-3 py-1.5 hover:bg-accent/10 transition">＋ 用途を追加</button>
                  )}
                </div>
              </Field>
              <Field label="料金シミュレーション" hint="管理料や時間で変わる単価があって自動計算が実際と合わない時は、出さないようにできます（目安の表だけ残ります）。目安の表をスタジオ指定の金額にするのはスクリプトで（priceEstimates）。">
                <label className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" {...register("hidePriceSimulator")} />
                  料金シミュレーションを出さない
                </label>
              </Field>
              <Field label="割増（時間帯・土日祝）" hint="例: 夜間 20時〜8時 +20%。「土日祝」にチェックすると曜日の割増（時間帯は無視）。重なる時間は高い方だけ適用されます。「N時間以上で割増なし」は長時間の予約でこの割増を免除する例外（0 = 設定なし）。">
                <div className="space-y-2">
                  {rateSurchargesArray.fields.map((f, idx) => (
                    <div key={f.id} className="grid grid-cols-[1fr_80px_70px_70px_80px_auto_auto_auto] gap-2 items-center">
                      <input type="text" {...register(`rateSurcharges.${idx}.label`)} className={inputClass} placeholder="例: 夜間" maxLength={40} />
                      <input type="number" {...register(`rateSurcharges.${idx}.percent`, { valueAsNumber: true })} className={inputClass} placeholder="+%" />
                      <input type="number" min={0} max={24} {...register(`rateSurcharges.${idx}.fromHour`, { valueAsNumber: true })} className={inputClass} placeholder="開始時" />
                      <input type="number" min={0} max={24} {...register(`rateSurcharges.${idx}.toHour`, { valueAsNumber: true })} className={inputClass} placeholder="終了時" />
                      {/* 2026-09-21: N時間以上で割増なし（0 = 設定なし）。例: STUDIO MONTFORT の土日祝は4時間以上で通常料金 */}
                      <input type="number" min={0} max={24} {...register(`rateSurcharges.${idx}.waiveFromHours`, { valueAsNumber: true })} className={inputClass} placeholder="免除h" title="N時間以上で割増なし（0 = 設定なし）" />
                      <label className="flex items-center gap-1.5 text-[12px] whitespace-nowrap"><input type="checkbox" {...register(`rateSurcharges.${idx}.holidays`)} className="accent-[#5ec8e8]" />土日祝</label>
                      <label className="flex items-center gap-1.5 text-[12px] whitespace-nowrap" title="「日曜・祝日のみ割増」の場合は外す"><input type="checkbox" {...register(`rateSurcharges.${idx}.includeSaturday`)} className="accent-[#5ec8e8]" />土曜も</label>
                      <button type="button" onClick={() => rateSurchargesArray.remove(idx)} className="mono text-[10px] text-muted hover:text-red-500 px-2">削除</button>
                    </div>
                  ))}
                  {rateSurchargesArray.fields.length < 4 && (
                    <button type="button" onClick={() => rateSurchargesArray.append({ label: "", labelEn: "", percent: 20, fromHour: 20, toHour: 8, holidays: false, includeSaturday: true, waiveFromHours: 0 })} className="mono text-[10px] tracking-[0.2em] uppercase border border-accent text-accent px-3 py-1.5 hover:bg-accent/10 transition">＋ 割増を追加</button>
                  )}
                </div>
              </Field>
              <Toggle label="表示金額は税込（オフ = 税別）" register={register("taxIncluded")} />
              <Toggle label="時間単価は「〜」（人数・内容で変わる最低額）" register={register("priceFrom")} />
              <Field label="追加費用" hint="照明・音響・機材・ピアノ使用など別途かかる費用（複数行可）">
                <textarea {...register("extraFees")} className={`${inputClass} resize-y min-h-[70px]`} rows={3} maxLength={500} placeholder="例: ホール照明・音響 別途／ピアノ使用 別途" />
              </Field>

            </StepCard>
          )}

          {step === "photos" && (
            <StepCard
              n={stepNo("photos")}
              title="写真"
              desc="カバー画像 1 枚 + ギャラリー（最大 40 枚）。ドラッグ&ドロップで public/uploads/ に保存、または既存ライブラリから選択。"
            >
              {/* スタジオが確認メールから送ってきた写真（2026-09-26 本人指示）。
                  採用するとギャラリー（カバー希望はカバー）に入るので、写真の作業の先頭に置く。 */}
              {studioPhotos.length > 0 && (
                <StudioPhotoInbox initial={studioPhotos} onChanged={() => router.refresh()} />
              )}
              {/* Library pickers */}
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setPickImageFor("cover")}
                  className="text-[12px] border border-line px-2 py-1 hover:border-accent transition"
                >
                  ライブラリからカバーを選択
                </button>
                <button
                  type="button"
                  onClick={() => setPickImageFor("gallery")}
                  className="text-[12px] border border-line px-2 py-1 hover:border-accent transition"
                >
                  ライブラリからギャラリーに追加
                </button>
              </div>
              <AssetPickerModal
                kind="image"
                open={pickImageFor !== null}
                onClose={() => setPickImageFor(null)}
                onPick={(a: Asset) => {
                  if (pickImageFor === "cover") {
                    const prevSrc = getValues("cover.src");
                    setValue("cover.src", a.url, { shouldDirty: true, shouldValidate: true });
                    if (prevSrc && prevSrc !== a.url) deferCleanup(initial.id, prevSrc);
                    setValue("cover.alt", a.label, { shouldDirty: true });
                    if (a.width) setValue("cover.width", a.width, { shouldDirty: true });
                    if (a.height) setValue("cover.height", a.height, { shouldDirty: true });
                  } else if (pickImageFor === "gallery") {
                    galleryArray.append({
                      src: a.url,
                      alt: a.label,
                      altEn: "",
                      width: a.width ?? 1600,
                      height: a.height ?? 1000,
                      focus: "center",
                    });
                  }
                }}
              />

              {/* COVER */}
              <div>
                <div className="mono text-[11px] font-semibold tracking-[0.2em] uppercase text-neutral-600 mb-1.5">
                  カバー画像（詳細ページのヘッダー） <span className="text-accent">*</span>
                </div>
                {watch("cover.src") ? (
                  <div className="border border-line bg-[#141414] p-2 relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={watch("cover.src")}
                      alt="cover preview"
                      className="w-full aspect-[16/9] object-cover"
                      style={{ objectPosition: watch("cover.focus") || "center" }}
                    />
                    {/* トリミング基準ピッカー（残す位置を指定。プレビューに即反映） */}
                    <div className="absolute bottom-3 left-3 flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-white bg-black/60 px-2 py-1 rounded">
                        表示位置 ▾
                      </span>
                      <FocusPicker
                        value={watch("cover.focus") || "center"}
                        onChange={(v) =>
                          setValue("cover.focus", v, { shouldDirty: true })
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        // ⚠ 差し替えは元ファイルをR2から削除する不可逆操作（本人指示 2026-08-13）。
                        if (!window.confirm("現在のファイルを差し替えます。\n差し替えると元のファイルは削除され、元に戻せません。\n\n続けますか？")) return;
                        const prevSrc = getValues("cover.src");
                        setValue("cover.src", "", { shouldDirty: true });
                        setValue("cover.alt", "", { shouldDirty: true });
                        if (prevSrc) deferCleanup(initial.id, prevSrc);
                      }}
                      className="absolute top-3 right-3 mono text-[10px] tracking-[0.22em] uppercase border border-line bg-bg/80 px-2 py-1 hover:border-accent hover:text-accent transition"
                    >
                      差し替え
                    </button>
                  </div>
                ) : (
                  <FileDropzone
                    propertyId={initial.id}
                    kind="image"
                    accept="image/*"
                    label="Cover image"
                    hint="JPEG / PNG / WebP / AVIF / GIF — 25 MB まで"
                    onUploaded={(f, name) => {
                      setValue("cover.src", f.url, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                      if (!getValues("cover.alt"))
                        setValue("cover.alt", name.replace(/\.[^.]+$/, ""), {
                          shouldDirty: true,
                        });
                      triggerAutoSave();
                    }}
                  />
                )}
                {watch("cover.src") && (
                  <p className="text-[12px] text-neutral-500 mt-1.5 leading-relaxed">
                    ↑ プレビュー左下の <span className="font-semibold text-neutral-700">「表示位置」</span>
                    で、詳細ページ上部（ヘッダー）に表示される位置を9点から調整できます。
                  </p>
                )}
                <Field
                  label="カバー画像 代替テキスト"
                  hint="読み上げ・SEO に使われます"
                  required
                >
                  <input
                    type="text"
                    {...register("cover.alt")}
                    className={inputClass}
                    placeholder="例: 白ホリゾント全景"
                  />
                </Field>
              </div>

              {/* GALLERY */}
              <div>
                <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60 mb-3">
                  ギャラリー ({galleryArray.fields.length} 枚)
                </div>

                {galleryArray.fields.length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
                    {galleryArray.fields.map((f, i) => (
                      <div
                        key={f.id}
                        className="relative border border-line bg-[#141414]"
                      >
                        {watch(`gallery.${i}.src`) ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={watch(`gallery.${i}.src`)}
                              alt=""
                              className="w-full aspect-[4/3] object-cover"
                              style={{
                                objectPosition:
                                  watch(`gallery.${i}.focus`) || "center",
                              }}
                            />
                            {/* トリミング基準ピッカー */}
                            <div className="absolute top-1.5 left-1.5">
                              <FocusPicker
                                value={watch(`gallery.${i}.focus`) || "center"}
                                onChange={(v) =>
                                  setValue(`gallery.${i}.focus`, v, {
                                    shouldDirty: true,
                                  })
                                }
                              />
                            </div>
                          </>
                        ) : (
                          <div className="w-full aspect-[4/3] flex items-center justify-center mono text-[10px] opacity-40">
                            no preview
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const src = watch(`gallery.${i}.src`);
                            galleryArray.remove(i);
                            if (src) deferCleanup(initial.id, src);
                          }}
                          className="absolute top-1.5 right-1.5 mono text-[9px] tracking-[0.22em] uppercase border border-line bg-bg/80 px-1.5 py-0.5 hover:border-accent hover:text-accent transition"
                        >
                          ×
                        </button>
                        <input
                          type="text"
                          {...register(`gallery.${i}.alt` as const)}
                          className="w-full bg-transparent border-t border-line px-2 py-1.5 text-[11px] mono focus:outline-none focus:border-accent"
                          placeholder="代替テキスト"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <FileDropzone
                  propertyId={initial.id}
                  kind="image"
                  accept="image/*"
                  multiple
                  label="Gallery photos (multi)"
                  hint="複数同時 OK"
                  onUploaded={(f, name) => {
                    galleryArray.append({
                      src: f.url,
                      alt: name.replace(/\.[^.]+$/, ""),
                      altEn: "",
                      width: 1600,
                      height: 1000,
                      focus: "center",
                    });
                    triggerAutoSave();
                  }}
                />
              </div>
              <div className="border-t border-line pt-6 mt-8">
                <SectionHead title="図面 / フロアプラン" hint="平面図・断面図など（PDF / 画像）。任意です。" />
              </div>

              {/* ── 図面 / フロアプラン ── */}
              <div className="border-t border-line pt-5 mt-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60">
                    図面 / フロアプラン
                  </div>
                  <button
                    type="button"
                    onClick={() => blueprintsArray.append({ label: "", labelEn: "", url: "", textEn: [], textEnFor: "", urlEn: "", urlEnFor: "" })}
                    className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                  >
                    + 追加
                  </button>
                </div>

                {blueprintsArray.fields.length === 0 && (
                  <div className="text-[12px] text-muted py-4 text-center border border-dashed border-line">
                    「+ 追加」で図面を登録（PDF / 画像 — 50 MB まで）
                  </div>
                )}

                <div className="space-y-3">
                  {blueprintsArray.fields.map((field, idx) => (
                    <div key={field.id} className="border border-line bg-[#141414] p-4 space-y-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="text"
                          {...register(`blueprints.${idx}.label`)}
                          className={`${inputClass} flex-1`}
                          placeholder="ラベル（例: 1F 平面図 / 断面図）"
                        />
                        <input
                          type="text"
                          {...register(`blueprints.${idx}.labelEn`)}
                          className={`${inputClass} flex-1 text-muted`}
                          placeholder="EN（未記入でOK・公開申請時に自動翻訳）"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const url = watch(`blueprints.${idx}.url`);
                            blueprintsArray.remove(idx);
                            if (url) deferCleanup(initial.id, url);
                          }}
                          className="mono text-[10px] text-muted hover:text-red-400 transition px-2"
                        >
                          削除
                        </button>
                      </div>
                      {watch(`blueprints.${idx}.url`) ? (
                        <div className="flex items-center gap-3">
                          <div className="mono text-[18px] text-accent">■</div>
                          <div className="flex-1 min-w-0 text-[11px] mono truncate">
                            {watch(`blueprints.${idx}.url`)}
                          </div>
                          <a
                            href={watch(`blueprints.${idx}.url`)}
                            target="_blank"
                            rel="noopener"
                            className="mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent px-3 py-1.5 hover:bg-accent/10 transition"
                          >
                            確認
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              // ⚠ 差し替えは元ファイルをR2から削除する不可逆操作（本人指示 2026-08-13）。
                              if (!window.confirm("現在のファイルを差し替えます。\n差し替えると元のファイルは削除され、元に戻せません。\n\n続けますか？")) return;
                              const url = watch(`blueprints.${idx}.url`);
                              setValue(`blueprints.${idx}.url`, "", { shouldDirty: true });
                              if (url) deferCleanup(initial.id, url);
                            }}
                            className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                          >
                            差し替え
                          </button>
                        </div>
                      ) : (
                        <FileDropzone
                          propertyId={initial.id}
                          kind="document"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          label="図面ファイル (PDF / 画像)"
                          hint="PDF / JPEG / PNG / WebP — 50 MB まで"
                          onUploaded={(f) => {
                            setValue(
                              `blueprints.${idx}.url`,
                              f.url,
                              { shouldDirty: true, shouldValidate: true },
                            );
                            triggerAutoSave();
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </StepCard>
          )}

          {step === "splat" && (
            <StepCard
              n={stepNo("splat")}
              title="3DGS データ"
              desc="3DGSファイルをアップロード。駐車場・1F・2F等フロア別に複数登録できます。注釈・メタ情報も同じページの下部にまとめてあります。"
            >
              {!isAdmin && (
                <div className="border border-accent/40 bg-accent/10 px-4 py-3 mb-5 text-[12.5px] leading-[1.85]">
                  3Dデータは運営が撮影後に差し込みます。<br />
                  この項目の入力は不要です（内容の確認のみ行えます）。
                </div>
              )}
              <fieldset disabled={!isAdmin} className="contents">
              {/* ── 3DGS アイテム (複数・ラベル付き) ── */}
              <div className="mt-4">
                <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
                  <div />
                  <button
                    type="button"
                    onClick={() => {
                      // ラベルは毎回イチから打ち直すのが手間なので「物件名＋半角スペース」
                      // を初期値にする（続けて「1F」「駐車場」等だけ打てば済む）。
                      const titleSeed = (getValues("title") || "").trim();
                      splatItemsArray.append({ id: crypto.randomUUID(), label: titleSeed ? `${titleSeed} ` : "", labelEn: "", splatUrl: "", previewVideoUrl: "", sizeMb: 0, notes: "", forSale: false, salePrice: 0, freePeriod: { enabled: false, startAt: null, endAt: null, note: "", afterEnd: "revert_to_price" as const }, saleDescription: "", saleDescriptionEn: "", accessLevel: "public" as const, downloadFileUrl: "", downloadFileSizeMb: 0, downloadFileFormat: "PLY & OBJ (ZIP)", downloadFiles: [], captureDevice: "Portalcam", license: "standard" as const, licenseOptions: [], editorialRightsCredit: "", usageRestrictions: { noAlteration: false, noDestruction: false, noDarkThemes: false, credit: "none" as const, creditText: "" }, downloadVersions: [] });
                      // 追加した行はすぐ入力するので開いておく。
                      const added = getValues("splatItems");
                      const last = added[added.length - 1];
                      if (last) setSplatOpen((m) => ({ ...m, [last.id]: true }));
                    }}
                    className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                  >
                    + 追加
                  </button>
                </div>


                {splatItemsArray.fields.length === 0 && (
                  <div className="text-[12px] text-muted py-4 text-center border border-dashed border-line">
                    「+ 追加」で 3DGS データを登録（駐車場・1F・2F 等）
                  </div>
                )}

                <div className="space-y-4">
                  {splatItemsArray.fields.map((field, idx) => {
                    // ── 進捗を「枠の色」で一覧表示する（2026-08-13）──
                    // 小さいプログレスバーだけでは全体のどこまで終わったか読めない、
                    // という運用側の指摘。行ごとに 3 状態で塗り分ける。
                    //   done      = プレビュー動画まで生成済み（青系）
                    //   running   = この行を今まさに処理中（アンバー）
                    //   それ以外  = 未アップロード / 動画未生成（既定色）
                    // ⚠⚠ 開閉状態のキーは「データ側の id」を使うこと。
                    //   useFieldArray の field.id は RHF が内部で randomUUID を
                    //   振り直す値で、**配列に setValue が走るたび全件作り直される**
                    //   （RHF の array subject が `fields.map(generateId)` する）。
                    //   これを開閉キーに使っていたため、3DGS のアップロード完了や
                    //   「差し替え」で splatItems.N.xxx を setValue した瞬間に
                    //   splatOpen のキーが全部迷子になり、
                    //     開いていた行が勝手に閉じる → ページ丈が数千px縮む →
                    //     ブラウザがスクロール位置をページ先頭側へ戻す
                    //   という「動画生成中にタブが閉じて先頭に戻される」不具合に
                    //   なっていた（2026-08-13 修正）。データ側 id は永続値なので
                    //   再レンダーでも保存でもぶれない。
                    const itemKey = watch(`splatItems.${idx}.id`) || field.id;
                    const itemHasSplat = !!watch(`splatItems.${idx}.splatUrl`);
                    const itemSplatUrl = watch(`splatItems.${idx}.splatUrl`) || "";
                    const itemPano = itemSplatUrl ? panoHave[itemSplatUrl] : undefined;
                    // 360° 画像が作れない形式（ZIP 以外）は従来の動画で完了扱い
                    const itemHasVideo = itemPano === true || (itemPano === null && !!watch(`splatItems.${idx}.previewVideoUrl`));
                    const itemRunning =
                      capture.capturedIdx === idx &&
                      (capture.state === "loading" ||
                        capture.state === "recording" ||
                        capture.state === "uploading");
                    const itemDone = itemHasSplat && itemHasVideo && !itemRunning;
                    // ── 状態は「枠の色」だけで示す（2026-08-13）──
                    //   灰 = 未アップロード / 橙 = 処理中 / 青 = 完了。
                    //   色で分かることは文字で重ねて書かない（二重表示にしない）。
                    //   文字を残すのは色で表せない「％」と、異常系（データはあるのに
                    //   動画が無い）だけ。凡例はリストの上に 1 箇所だけ置く。
                    const rowClass = itemRunning
                      ? "border-amber-400 bg-amber-400/[0.12]"
                      : itemDone
                        ? "border-[#5ec8e8] bg-[#5ec8e8]/[0.12]"
                        : "border-line bg-[#141414]";
                    // 色だけでは読めない人・読み上げ向けに状態をテキストでも持たせる
                    const rowState = itemRunning
                      ? "360°プレビューを作成中"
                      : itemDone
                        ? "完了（360°プレビューあり）"
                        : itemHasSplat
                          ? "360°プレビューなし"
                          : "未アップロード";
                    return (
                    <div
                      key={field.id}
                      aria-label={`${idx + 1}件目: ${rowState}`}
                      title={rowState}
                      className={`border p-4 space-y-3 transition-colors ${rowClass}`}
                    >
                      <div className={`${styles.sceneHeader} flex items-center gap-3`}>
                        <span className="mono text-[10px] text-accent opacity-60 w-5 shrink-0">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <input
                          type="text"
                          {...register(`splatItems.${idx}.label`)}
                          className={`${inputClass} flex-1`}
                          placeholder="ラベル（例: 1F / 駐車場 / 屋上）"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            // ⚠ この削除は R2 の実ファイル(3DGS本体・プレビュー動画・
                            //   DL用ZIP)も消す不可逆操作。誤爆すると再アップロードに
                            //   なるため確認を1回挟む（本人指示 2026-08-13）。
                            const item = getValues(`splatItems.${idx}`);
                            const name = (item.label || "").trim() || `${idx + 1}件目`;
                            if (!window.confirm(`「${name}」の3DGSデータを削除します。
アップロード済みのファイルも一緒に削除され、元に戻せません。

削除しますか？`)) return;
                            splatItemsArray.remove(idx);
                            if (previewItemIdx === idx) setPreviewItemIdx(null);
                            const urls = [
                              item.splatUrl,
                              item.previewVideoUrl,
                              item.downloadFileUrl,
                              ...(item.downloadFiles ?? []).map((f) => f.url),
                            ].filter(Boolean) as string[];
                            for (const url of urls) {
                              deferCleanup(initial.id, url);
                            }
                          }}
                          className="mono text-[10px] text-muted hover:text-red-400 transition px-2"
                        >
                          削除
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSplatOpen((m) => ({ ...m, [itemKey]: !m[itemKey] }))
                          }
                          aria-expanded={!!splatOpen[itemKey]}
                          className="mono text-[10px] tracking-[0.18em] uppercase border border-line px-3 py-1.5 text-muted hover:text-accent hover:border-accent transition shrink-0"
                        >
                          {splatOpen[itemKey] ? "閉じる" : "開く"}
                        </button>
                      </div>

                      {/* ⚠ 本体は既定で畳む。ファイル数に比例して伸び、3件で5000pxを超える。
                          開いている行だけ詳細を出す（開閉状態は splatOpen で行ID別に保持）。
                          容量・URL・販売状態などの詳細は「開く」の中だけに置き、
                          畳んでいる間は 1 行 = 1 データの密度を保つ。 */}
                      {!splatOpen[itemKey] && (itemRunning || (itemHasSplat && !itemHasVideo)) && (
                        <div className="mono text-[10px] flex items-center gap-2">
                          {itemRunning ? (
                            <span className="text-amber-600">
                              生成中{capture.progressPct > 0 ? ` ${capture.progressPct}%` : "…"}
                            </span>
                          ) : (
                            <span className="text-muted">プレビュー動画なし</span>
                          )}
                        </div>
                      )}

                      {!splatOpen[itemKey] ? null : (
                      <>

                      <div className="mono text-[9px] tracking-[0.2em] uppercase text-accent/60">
                        ① ビューアー用 3DGS ファイル
                      </div>
                      {inlineSceneId && inlineSceneId === watch(`splatItems.${idx}.id`) && (
                        <SceneEditor
                          inline
                          propertyId={initial.id}
                          sceneId={inlineSceneId}
                          label={watch(`splatItems.${idx}.label`)}
                          published={initial.status === "published"}
                          onClose={() => setInlineSceneId(null)}
                          onAttached={onInlineSceneAttached}
                        />
                      )}
                      {watch(`splatItems.${idx}.splatUrl`) ? (
                        <div className="flex items-center gap-3">
                          <div className="mono text-[18px] text-accent">●</div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[11px] mono truncate">
                              {watch(`splatItems.${idx}.splatUrl`)}
                            </div>
                            <div className="text-[10px] text-muted mt-0.5">
                              {displaySceneSizeMb({ sizeMb: watch(`splatItems.${idx}.sizeMb`), streamUrl: watch(`splatItems.${idx}.streamUrl`), streamSizeMb: watch(`splatItems.${idx}.streamSizeMb`) })} MB
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPreviewItemIdx(previewItemIdx === idx ? null : idx)}
                            className="mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent px-3 py-1.5 hover:bg-accent/10 transition"
                          >
                            {previewItemIdx === idx ? "閉じる" : "プレビュー"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void openSceneEditor(idx)}
                            className="mono text-[10px] tracking-[0.22em] uppercase border border-accent text-accent px-3 py-1.5 hover:bg-accent/10 transition"
                          >
                            {inlineSceneId === watch(`splatItems.${idx}.id`) ? "編集中" : "編集 ↗"}
                          </button>
                          {/* 再撮影/動画生成ボタンの表示条件は「行ごと」に判定する。
                              以前は `capture.state === "idle"` というグローバル状態で
                              ゲートしていたため、いずれかの行で 1 度キャプチャすると
                              state が "done"/"error" のまま idle に戻らず、全行から
                              ボタンが消えて他の 3DGS を再撮影できなくなっていた。
                              → 「この行で今まさにキャプチャ実行中」のときだけ隠す。
                                 他行は常に表示し、実行中なら startCapture がキューへ積む。 */}
                          {watch(`splatItems.${idx}.splatUrl`) &&
                            itemPano === false &&
                            !(
                              capture.capturedIdx === idx &&
                              (capture.state === "loading" ||
                                capture.state === "recording" ||
                                capture.state === "uploading")
                            ) && (
                            <button
                              type="button"
                              onClick={() => capture.startCapture(watch(`splatItems.${idx}.splatUrl`), initial.id, idx, captureWarmupMs)}
                              className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                            >
                              360°生成
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              // ⚠ 差し替えは元ファイルをR2から削除する不可逆操作（本人指示 2026-08-13）。
                              if (!window.confirm("現在のファイルを差し替えます。\n差し替えると元のファイルは削除され、元に戻せません。\n\n続けますか？")) return;
                              const prevUrl = getValues(`splatItems.${idx}.splatUrl`);
                              setValue(`splatItems.${idx}.splatUrl`, "", { shouldDirty: true });
                              setValue(`splatItems.${idx}.sizeMb`, 0, { shouldDirty: true });
                              if (previewItemIdx === idx) setPreviewItemIdx(null);
                              if (prevUrl) deferCleanup(initial.id, prevUrl);
                            }}
                            className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                          >
                            差し替え
                          </button>
                        </div>
                      ) : (
                        <FileDropzone
                          propertyId={initial.id}
                          kind="splat"
                          accept=".splat,.ply,.ksplat,.rad,.zip"
                          label="3DGS file (.splat / .ply / .ksplat / .rad / .zip)"
                          hint="3 GB まで"
                          onUploaded={(f) => {
                            const now = new Date();
                            const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
                            const uploadedUrl = f.url;
                            setValue(
                              `splatItems.${idx}.splatUrl`,
                              uploadedUrl,
                              { shouldDirty: true, shouldValidate: true },
                            );
                            setValue(
                              `splatItems.${idx}.sizeMb`,
                              Math.max(1, Math.round(f.size / 1024 / 1024)),
                              { shouldDirty: true },
                            );
                            if (!watch("scannedAt")) {
                              setValue("scannedAt", today, { shouldDirty: true });
                            }
                            setValue("splatDataUpdatedAt", now.toISOString(), { shouldDirty: true });
                            triggerAutoSave();
                            capture.startCapture(uploadedUrl, initial.id, idx, captureWarmupMs);
                          }}
                        />
                      )}

                      {isAdmin && (watch(`splatItems.${idx}.editVersions`)?.length ?? 0) > 0 && (
                        <details className="text-[11px]">
                          <summary className="mono text-[10px] tracking-[0.2em] uppercase text-muted cursor-pointer">
                            オンライン編集の履歴（{watch(`splatItems.${idx}.editVersions`)?.length}件）
                          </summary>
                          <ul className="mt-2 space-y-1.5">
                            {[...(watch(`splatItems.${idx}.editVersions`) ?? [])].map((version, vIdx) => ({ version, vIdx })).reverse().map(({ version, vIdx }) => (
                              <li key={version.key} className="flex items-center gap-3 flex-wrap">
                                <span className="mono">{vIdx === 0 ? "最初の版" : `版 ${vIdx}`}</span>
                                <span className="text-muted">{new Date(version.savedAt).toLocaleString("ja-JP")} まで表示</span>
                                <span className="text-muted">{version.sizeMb} MB</span>
                                <button
                                  type="button"
                                  onClick={() => void revertSceneVersion(idx, version.key)}
                                  className="mono text-[10px] tracking-[0.2em] border border-line px-2 py-1 hover:border-accent hover:text-accent transition"
                                >
                                  この版に戻す
                                </button>
                              </li>
                            ))}
                          </ul>
                          <p className="text-[10px] text-muted mt-2">
                            最初の版と直近4版を保持します。それより古い版は履歴から外れ、未使用ファイルの整理で削除できるようになります。戻しても販売用データは変わりません。
                          </p>
                        </details>
                      )}

                      {capture.state !== "idle" && capture.state !== "done" && capture.capturedIdx === idx && (
                        <div className="py-2">
                          <div className="flex items-center gap-2 text-[11px] mono text-accent">
                            <span className="inline-block w-3 h-3 rounded-full bg-accent animate-pulse" />
                            {capture.progress}
                            {capture.queueLength > 0 && (
                              <span className="text-muted text-[9px]">（残り {capture.queueLength} 件）</span>
                            )}
                            <button type="button" onClick={capture.cancel} className="text-muted hover:text-ink ml-auto text-[10px]">
                              キャンセル
                            </button>
                          </div>
                          {capture.state === "recording" && capture.progressPct > 0 && (
                            <div className="mt-1.5 h-1 bg-[#222] rounded overflow-hidden">
                              <div
                                className="h-full bg-accent transition-all duration-700"
                                style={{ width: `${capture.progressPct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {previewItemIdx === idx && watch(`splatItems.${idx}.splatUrl`) && (
                        <div className="border border-line bg-black overflow-hidden" style={{ aspectRatio: "16/9" }}>
                          {itemPano === true ? (
                            <div className="relative w-full h-full">
                              <PanoPreview
                                streamUrl={"/api/viewer-stream/" + itemSplatUrl.replace(/^\/+/, "").replace(/^api\/(r2|viewer-stream)\//, "")}
                                onMissing={() => {}}
                              />
                            </div>
                          ) : watch(`splatItems.${idx}.previewVideoUrl`) ? (
                            <video
                              src={watch(`splatItems.${idx}.previewVideoUrl`)}
                              className="w-full h-full object-cover"
                              autoPlay
                              loop
                              muted
                              playsInline
                            />
                          ) : (
                            <iframe
                              src={buildViewerUrl(watch(`splatItems.${idx}.splatUrl`))}
                              title={`3DGS プレビュー: ${watch(`splatItems.${idx}.label`) || `#${idx + 1}`}`}
                              className="w-full h-full border-0"
                              allow="fullscreen; xr-spatial-tracking; gyroscope; accelerometer"
                              sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-popups"
                            />
                          )}
                        </div>
                      )}

                      {/* Per-item data sale settings */}
                      <div className="border-t border-line/40 pt-3 mt-3">
                        <label className="flex items-center gap-3 cursor-pointer mb-3">
                          <input
                            type="checkbox"
                            {...register(`splatItems.${idx}.forSale`)}
                            className="w-4 h-4 accent-accent"
                          />
                          <span className="text-[11px] mono tracking-[0.14em] uppercase opacity-70">③ このデータを販売する</span>
                        </label>

                        {watch(`splatItems.${idx}.forSale`) && (
                          <div className="space-y-3 pl-7">
                            <Field
                              label="デフォルト価格 (税込・円)"
                              hint="下の「複数ライセンス販売」が未設定の場合に使われる価格。"
                            >
                              <SalePriceInput
                                value={watch(`splatItems.${idx}.salePrice`)}
                                onChange={(v) => setValue(`splatItems.${idx}.salePrice`, v, { shouldDirty: true })}
                              />
                            </Field>
                            <Field label="販売説明文" hint="">
                              <textarea
                                {...register(`splatItems.${idx}.saleDescription`)}
                                className={inputClass}
                                rows={2}
                                maxLength={1000}
                                placeholder="例: 高精細3DGSデータ。商用利用可。"
                              />
                            </Field>
                            {showEn && (
                              <Field label="販売説明文（英語・EN版で表示／未記入でOK）" hint="空欄のままで構いません。公開作業のときに運営側でAI翻訳して埋めます（内容は公開前に確認します）。">
                                <textarea
                                  {...register(`splatItems.${idx}.saleDescriptionEn`)}
                                  className={inputClass}
                                  rows={2}
                                  maxLength={2000}
                                  placeholder="e.g. High-detail 3DGS data. Commercial use allowed.（空欄なら日本語をそのまま表示）"
                                />
                              </Field>
                            )}

                            <FreePeriodItemEditor
                              value={watch(`splatItems.${idx}.freePeriod`)}
                              onChange={(v) => setValue(`splatItems.${idx}.freePeriod`, v, { shouldDirty: true })}
                            />

                            {/* ── ダウンロード用ファイル (PLY & OBJ ZIP) ── */}
                            <div className="border border-dashed border-accent/30 p-3 space-y-2">
                              <div className="mono text-[11px] font-semibold tracking-[0.18em] uppercase text-accent mb-2">
                                一括ダウンロードファイル（全形式まとめ ZIP）
                              </div>
                              <div className="text-[10px] text-muted mb-2">
                                ※ ビューアー用3DGSファイルとは別。購入者が「一括ダウンロード」で取得する全形式入りZIP。
                                個別形式は下の「マルチ形式」で追加（任意）。
                              </div>
                              {watch(`splatItems.${idx}.downloadFileUrl`) ? (
                                <div className="flex items-center gap-3">
                                  <div className="mono text-[18px] text-green-400">●</div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-[11px] mono truncate">
                                      {watch(`splatItems.${idx}.downloadFileUrl`)}
                                    </div>
                                    <div className="text-[10px] text-muted mt-0.5">
                                      {watch(`splatItems.${idx}.downloadFileSizeMb`)} MB ・ {watch(`splatItems.${idx}.downloadFileFormat`) || "PLY & OBJ (ZIP)"}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      // ⚠ 差し替えは元ファイルをR2から削除する不可逆操作（本人指示 2026-08-13）。
                                      if (!window.confirm("現在のファイルを差し替えます。\n差し替えると元のファイルは削除され、元に戻せません。\n\n続けますか？")) return;
                                      const prevUrl = getValues(`splatItems.${idx}.downloadFileUrl`);
                                      setValue(`splatItems.${idx}.downloadFileUrl`, "", { shouldDirty: true });
                                      setValue(`splatItems.${idx}.downloadFileSizeMb`, 0, { shouldDirty: true });
                                      if (prevUrl) deferCleanup(initial.id, prevUrl);
                                    }}
                                    className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                                  >
                                    差し替え
                                  </button>
                                </div>
                              ) : (
                                <FileDropzone
                                  propertyId={initial.id}
                                  kind="zip"
                                  accept=".zip,.ply,.obj"
                                  label="PLY & OBJ ZIP ファイル (.zip / .ply / .obj)"
                                  hint="販売用ダウンロードデータ — 20 GB まで"
                                  onUploaded={(f) => {
                                    const uploadedUrl = f.url;
                                    setValue(`splatItems.${idx}.downloadFileUrl`, uploadedUrl, { shouldDirty: true, shouldValidate: true });
                                    setValue(`splatItems.${idx}.downloadFileSizeMb`, Math.max(1, Math.round(f.size / 1024 / 1024)), { shouldDirty: true });
                                    // 形式が未入力なら拡張子から自動セット（zipはバンドル表記のため上書きしない）。
                                    const fmt = formatFromUrl(uploadedUrl);
                                    if (fmt && fmt !== "ZIP" && !watch(`splatItems.${idx}.downloadFileFormat`)) {
                                      setValue(`splatItems.${idx}.downloadFileFormat`, fmt, { shouldDirty: true });
                                    }
                                    triggerAutoSave();
                                  }}
                                />
                              )}
                              <Field label="ファイル形式（単一・フォールバック用）" hint="">
                                <input
                                  type="text"
                                  {...register(`splatItems.${idx}.downloadFileFormat`)}
                                  className={inputClass}
                                  placeholder="PLY & OBJ (ZIP)"
                                />
                              </Field>
                            </div>

                            {/* ── マルチ形式ダウンロード（TurboSquid風） ── */}
                            <DownloadFilesEditor
                              control={control}
                              register={register}
                              setValue={setValue}
                              watch={watch}
                              propertyId={initial.id}
                              idx={idx}
                            />

                            {/* ── 日付別バージョン管理（再スキャン等の更新履歴） ── */}
                            <DownloadVersionsEditor
                              control={control}
                              register={register}
                              setValue={setValue}
                              watch={watch}
                              propertyId={initial.id}
                              idx={idx}
                            />

                            {/* ── 商品スペック ── */}
                            <div className="grid sm:grid-cols-2 gap-3">
                              <Field label="データ容量（スペック表示）" hint="アップロード時のファイルサイズから自動表示（編集不可）。旧・点群数は参考にならないため撤去。">
                                <div className={inputClass + " flex items-center gap-2 opacity-80"}>
                                  <span>3DGS {displaySceneSizeMb({ sizeMb: watch(`splatItems.${idx}.sizeMb`), streamUrl: watch(`splatItems.${idx}.streamUrl`), streamSizeMb: watch(`splatItems.${idx}.streamSizeMb`) })} MB</span>
                                  {!!watch(`splatItems.${idx}.downloadFileSizeMb`) && (
                                    <span className="text-muted">
                                      ／ DL {watch(`splatItems.${idx}.downloadFileSizeMb`)} MB
                                    </span>
                                  )}
                                </div>
                              </Field>
                              <Field label="撮影機材">
                                {(() => {
                                  const current = watch(`splatItems.${idx}.captureDevice`) || "";
                                  // 既存データがプルダウンの2択以外の値を持っていた場合
                                  // (例: 旧「自由入力」時代のレコード)、選択肢から消えて
                                  // 保存時に値が意図せず書き換わらないよう、その値も
                                  // 選択肢として保持する（プルダウン化に伴うデータ破壊防止）。
                                  const options =
                                    current && !CAPTURE_DEVICE_OPTIONS.includes(current as never)
                                      ? [...CAPTURE_DEVICE_OPTIONS, current]
                                      : CAPTURE_DEVICE_OPTIONS;
                                  return (
                                    <select
                                      {...register(`splatItems.${idx}.captureDevice`)}
                                      className={inputClass}
                                    >
                                      <option value="">— 選択 —</option>
                                      {options.map((o) => (
                                        <option key={o} value={o}>
                                          {o}
                                        </option>
                                      ))}
                                    </select>
                                  );
                                })()}
                              </Field>
                            </div>

                            {/* ── ライセンス ── */}
                            <Field
                              label="デフォルトライセンス区分"
                              hint="下の「複数ライセンス販売」が未設定の場合に使われる区分。"
                            >
                              <select
                                {...register(`splatItems.${idx}.license`)}
                                className={inputClass}
                              >
                                {DATA_LICENSES.map((l) => (
                                  <option key={l} value={l} className="bg-bg">
                                    {DATA_LICENSE_LABEL[l]} — {DATA_LICENSE_DESC[l]}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            {watch(`splatItems.${idx}.license`) === "editorial" &&
                              (watch(`splatItems.${idx}.licenseOptions`) || []).length === 0 && (
                                <Field
                                  label="権利表記（エディトリアル利用時・公開に必須）"
                                  hint="ニュース・報道等での利用に必要な権利者クレジット表記。例:「Photo: ロケハン3D」「© 渋谷区」等。"
                                >
                                  <input
                                    {...register(`splatItems.${idx}.editorialRightsCredit`)}
                                    className={inputClass}
                                    placeholder="例: Photo courtesy of ロケハン3D"
                                  />
                                </Field>
                              )}

                            {/* ── 複数ライセンス販売（任意・価格をライセンスごとに調整） ── */}
                            <Field
                              label="複数ライセンス販売（任意）"
                              hint="1つ以上チェックすると、購入者はここから選んで購入するようになります（上のデフォルト価格/区分より優先）。ライセンスごとに価格を変えられます。"
                            >
                              <LicenseOptionsEditor idx={idx} watch={watch} setValue={setValue} />
                            </Field>

                            {/* ── 施設の利用条件（施設契約の別紙どおりに設定） ── */}
                            <Field
                              label="施設の利用条件（任意）"
                              hint="施設との契約で許可されていない表現にチェック。購入画面に表示され、購入者は購入規約により守る義務を負います。自社撮影など制限がない物件は空のままで構いません。"
                            >
                              <div className="space-y-2 text-[12.5px]">
                                {([
                                  ["noAlteration", "施設の改変（色・装飾・看板の変更など）を含む表現は不可"],
                                  ["noDestruction", "施設が壊れる・燃える・廃墟化するなどの表現は不可"],
                                  ["noDarkThemes", "ホラー・犯罪・暴力を扱う作品での利用は不可"],
                                ] as const).map(([key, label]) => (
                                  <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      {...register(`splatItems.${idx}.usageRestrictions.${key}`)}
                                      className="w-4 h-4 accent-accent shrink-0"
                                    />
                                    {label}
                                  </label>
                                ))}
                                <select
                                  {...register(`splatItems.${idx}.usageRestrictions.credit`)}
                                  className={inputClass}
                                >
                                  <option value="none" className="bg-bg">作品での施設名クレジット：指定なし</option>
                                  <option value="required" className="bg-bg">作品での施設名クレジット：必要</option>
                                  <option value="hide_name" className="bg-bg">作品での施設名クレジット：施設名を出さない</option>
                                </select>
                                {watch(`splatItems.${idx}.usageRestrictions.credit`) === "required" && (
                                  <input
                                    {...register(`splatItems.${idx}.usageRestrictions.creditText`)}
                                    className={inputClass}
                                    placeholder="クレジット表記（例: 撮影協力 ○○スタジオ）"
                                  />
                                )}
                              </div>
                            </Field>
                          </div>
                        )}

                        {/* ── 閲覧権限 ── */}
                        <Field label="閲覧権限" hint="バックヤード・バックステージは制限あり、ドーム天井構造・リギング等はNDA限定に設定">
                          <select
                            {...register(`splatItems.${idx}.accessLevel`)}
                            className={inputClass}
                          >
                            <option value="public">制限なし（一般公開）</option>
                            <option value="restricted">制限あり（制作会社 Team プラン限定）</option>
                            <option value="nda_only">NDA 限定（機密構造・リギング情報を含む）</option>
                          </select>
                        </Field>
                      </div>
                      </>
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>


              {/* ── 共通メタ ── */}
              <div className="border-t border-line pt-5 mt-6">
                <div className="grid md:grid-cols-2 gap-5">
                  <Field label="アップロード日">
                    <div className={`${inputClass} bg-[#1a1a1a] cursor-default`}>
                      {watch("scannedAt") || "—"}
                    </div>
                  </Field>
                  <Field label="最終更新">
                    <div className={`${inputClass} bg-[#1a1a1a] cursor-default`}>
                      {mounted ? (fmtLocalDateTime(watch("splatDataUpdatedAt")) || "—") : "—"}
                    </div>
                  </Field>
                </div>

                <Field
                  label="ポイントコスト (1 件視聴の消費数)"
                  hint="閲覧者のサブスクは月次ポイント制。サイズが大きいほど消費ポイント多。"
                >
                  <select
                    {...register("tokenCost", { valueAsNumber: true })}
                    className={inputClass}
                  >
                    {TOKEN_COST_VALUES.map((n) => (
                      <option key={n} value={n} className="bg-bg">
                        {n} ポイント — {TOKEN_COST_LABEL[n]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  label="空間の複雑さ（社内分析用・公開されません）"
                  hint="判定軸は「3Dが、この物件の写真＋図面に勝つか」。広さ(ポイントコスト)とは別軸で、小さくても多部屋なら複雑、広くても白ホリ単室なら単純。どの空間タイプが実際に見られたかを後から集計するために記録します。"
                >
                  <select {...register("spatialComplexity")} className={inputClass}>
                    <option value="unset" className="bg-bg">未分類</option>
                    <option value="complex" className="bg-bg">
                      複雑 — 多部屋ハウス・特殊内装・複雑構造（3Dが効く）
                    </option>
                    <option value="simple" className="bg-bg">
                      単純 — 白ホリ等の単室（写真＋図面でほぼ足りる）
                    </option>
                  </select>
                </Field>
              </div>

              {/* Data sale fields are now per-splatItem (forSale/salePrice/saleDescription) */}
              </fieldset>
            </StepCard>
          )}

          {step === "publish" && (
            <StepCard
              n={stepNo("publish")}
              title="公開設定"
              desc="下書き → 公開申請（英訳・スタジオへ確認メール）→ 公開 の順に進めます。"
            >
              <PublishFlowPanel
                stage={currentStage}
                ready={reviewReady}
                flow={watch("publishFlow") ?? EMPTY_PUBLISH_FLOW}
                contactEmail={watch("contactEmail") ?? ""}
                consent={watch("dataSaleConsent") ?? EMPTY_DATA_SALE_CONSENT}
                missingRequired={requestReadiness.missing}
                missingEnglish={missingEnglishFields(watch())}
                busy={publishing}
                mounted={mounted}
                notice={flowNotice}
                onRequest={onRequestReview}
                onResend={onResendStudioMail}
                onSetConfirmed={onSetStudioConfirmed}
                onSetChangesRequested={onSetChangesRequested}
                onSetDataSale={onSetDataSale}
                onWithdraw={onWithdrawReview}
                onPublish={onPublish}
              />
              <div className="border border-line p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60 mb-1">
                      Current status
                    </div>
                    <StatusPill status={currentStatus} stage={currentStage} ready={reviewReady} />
                  </div>
                  <div className="mono text-[10px] text-muted">
                    ID: {initial.id}
                  </div>
                </div>

                <Checklist data={watch()} />

                <div className="pt-4 border-t border-line text-[12px] text-muted leading-[1.7]">
                  公開後、編集中の内容は引き続き下書きとして保存され、
                  「公開する」を再度押すまで本番には反映されません。
                </div>

                <div className="pt-4 border-t border-line">
                  <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60 mb-2">
                    タイムスタンプ
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
                    <dt className="mono text-[10px] tracking-[0.22em] uppercase opacity-50">作成</dt>
                    <dd className="mono text-[11px]">
                      {mounted ? (fmtLocalDateTime(watch("createdAt")) || "—") : "—"}
                    </dd>
                    <dt className="mono text-[10px] tracking-[0.22em] uppercase opacity-50">最終更新</dt>
                    <dd className="mono text-[11px]">
                      {mounted ? (fmtLocalDateTime(watch("updatedAt")) || "—") : "—"}
                    </dd>
                  </dl>
                </div>
              </div>

              {/* ⚠ 「Danger zone（アーカイブ / 完全削除）」は 2026-08-13 に
                  エディターから非表示にした（本人指示）。日常の編集画面に
                  取り返しのつかない操作を置いておく理由がない。
                  onArchive / onDelete と各アクションは残してあるので、
                  必要になったらここを戻すだけで復活する。
                  物件一覧（/admin/properties）側の一括操作は従来どおり。 */}
            </StepCard>
          )}
        </section>

        {/* Step nav */}
        <div className="flex justify-between mt-10 pt-6 border-t border-line">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setStep(STEPS[currentIdx - 1].id)}
            className="mono text-[11px] tracking-[0.22em] uppercase border border-line px-4 py-2 hover:border-ink transition disabled:opacity-30"
          >
            ← {currentIdx > 0 ? STEPS[currentIdx - 1].label : ""}
          </button>
          <button
            type="button"
            disabled={currentIdx === STEPS.length - 1}
            onClick={() => setStep(STEPS[currentIdx + 1].id)}
            className="mono text-[11px] tracking-[0.22em] uppercase border border-accent text-accent px-5 py-2 hover:bg-accent hover:text-bg transition disabled:opacity-30"
          >
            {currentIdx < STEPS.length - 1
              ? `${STEPS[currentIdx + 1].label} →`
              : ""}
          </button>
        </div>
      </div>
    </form>
  );
}

// --- small UI helpers ------------------------------------------------------

/** 撮影機材のプルダウン選択肢。自由入力は無し（固定2択）。 */
const CAPTURE_DEVICE_OPTIONS = ["Portalcam", "K2"] as const;
/** 利用可能な時間帯の選択肢。分単位の予約は無いので時間のみ。
    ⚠ schemas.ts の customHoursStart/End は "([01]\d|2[0-3]):[0-5]\d" で 00〜23時までしか
      許可していない（24:00 は弾かれる）ので、選択肢もそれに合わせて 00〜23 に揃える。 */
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));

const inputClass =
  "w-full bg-white text-[#111] border border-neutral-300 px-3 py-2.5 text-[15px] font-medium focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/25 transition mono placeholder:text-[#9aa0a6] placeholder:font-normal";

/** アップロードファイルの拡張子から表示用フォーマット名を推定（自動入力用）。 */
function formatFromUrl(url: string): string {
  const ext = (url.split("?")[0].match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase();
  const map: Record<string, string> = {
    rad: "3DGS RAD",
    ply: "PLY",
    obj: "OBJ",
    zip: "ZIP",
    splat: "SPLAT",
    ksplat: "KSPLAT",
    glb: "GLB",
    gltf: "glTF",
    fbx: "FBX",
  };
  return map[ext] || ext.toUpperCase();
}

/** 画像トリミングのフォーカス位置（object-position 値）。3×3 の9点。 */
const FOCUS_POSITIONS = [
  "left top",
  "center top",
  "right top",
  "left center",
  "center",
  "right center",
  "left bottom",
  "center bottom",
  "right bottom",
] as const;

/**
 * 画像の切り抜き基準（object-position）を 3×3 グリッドで指定するピッカー。
 * 多様なアスペクト比の写真を object-cover で切る際に「写真のどこを残すか」を選ぶ。
 */
function FocusPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const active = value || "center";
  return (
    <div
      className="inline-grid grid-cols-3 gap-0.5 bg-black/55 backdrop-blur-sm p-1 rounded"
      title="トリミング基準（残す位置）"
    >
      {FOCUS_POSITIONS.map((pos) => (
        <button
          key={pos}
          type="button"
          aria-label={`トリミング基準: ${pos}`}
          onClick={() => onChange(pos)}
          className={`w-3.5 h-3.5 rounded-[2px] border transition ${
            active === pos
              ? "bg-accent border-accent"
              : "bg-white/25 border-white/40 hover:bg-white/60"
          }`}
        />
      ))}
    </div>
  );
}

/** 電源仕様のクイック入力プリセット（「なし」含む）。 */
const POWER_PRESETS = [
  "なし",
  "100V 15A",
  "100V 20A",
  "100V 30A",
  "200V 単相",
  "三相 200V",
  "簡易電源 (発電機推奨)",
] as const;

/**
 * 候補から選択、無ければ「その他（自由入力）」でテキスト入力に切り替わる
 * 汎用セレクト（任意の文字列を保持できる）。スタジオ種類・エリア等で共用。
 */
function SuggestSelect({
  value,
  onChange,
  options: rawOptions,
  placeholder = "自由入力",
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  placeholder?: string;
}) {
  const options = rawOptions.filter((s) => s !== "その他");
  const inList = options.includes(value);
  const [freeMode, setFreeMode] = useState(value !== "" && !inList);

  return (
    <div className="space-y-2">
      <select
        value={freeMode ? "__other__" : value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "__other__") {
            setFreeMode(true);
            onChange("");
          } else {
            setFreeMode(false);
            onChange(v);
          }
        }}
        className={inputClass}
      >
        <option value="">— 選択 —</option>
        {options.map((s) => (
          <option key={s} value={s} className="bg-white">
            {s}
          </option>
        ))}
        <option value="__other__" className="bg-white">
          その他（自由入力）
        </option>
      </select>
      {freeMode && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass}
          placeholder={placeholder}
        />
      )}
    </div>
  );
}

/** splatItem ごとのマルチ形式ダウンロード編集（ネスト配列＋形式別アップロード）。 */
function DownloadFilesEditor({
  control,
  register,
  setValue,
  watch,
  propertyId,
  idx,
}: {
  control: Control<Property>;
  register: UseFormRegister<Property>;
  setValue: UseFormSetValue<Property>;
  watch: UseFormWatch<Property>;
  propertyId: string;
  idx: number;
}) {
  const fa = useFieldArray({ control, name: `splatItems.${idx}.downloadFiles` });
  return (
    <div className="border border-dashed border-accent/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="mono text-[11px] font-semibold tracking-[0.18em] uppercase text-accent">
          マルチ形式ダウンロード（任意）
        </div>
        <button
          type="button"
          onClick={() => fa.append({ format: "", url: "", sizeMb: 0 })}
          className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-2 py-1 hover:border-accent hover:text-accent transition"
        >
          + 形式を追加
        </button>
      </div>
      <p className="text-[10px] text-muted">
        形式ごとに本物のファイルをアップロード（PLY / RAD / OBJ 等）。空欄なら上の単一ファイルを使用。
      </p>
      {fa.fields.map((f, fi) => {
        const url = watch(`splatItems.${idx}.downloadFiles.${fi}.url`);
        const size = watch(`splatItems.${idx}.downloadFiles.${fi}.sizeMb`);
        return (
          <div key={f.id} className="border border-line p-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                {...register(`splatItems.${idx}.downloadFiles.${fi}.format`)}
                placeholder="形式 (PLY / RAD / OBJ)"
                className={inputClass + " flex-1 min-w-[110px]"}
              />
              <input
                type="number"
                {...register(`splatItems.${idx}.downloadFiles.${fi}.sizeMb`, { valueAsNumber: true })}
                placeholder="MB"
                className={inputClass + " w-24"}
              />
              <button
                type="button"
                onClick={() => {
                  fa.remove(fi);
                  if (url) deferCleanup(propertyId, url);
                }}
                className="mono text-[12px] border border-line px-2 py-2 hover:border-red-400 hover:text-red-400 transition"
                aria-label="削除"
              >
                ×
              </button>
            </div>
            {url ? (
              <div className="flex items-center gap-2">
                <span className="mono text-[18px] text-green-400">●</span>
                <div className="flex-1 min-w-0">
                  <div className="mono text-[10px] truncate">{url}</div>
                  <div className="text-[10px] text-muted">{size || 0} MB</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setValue(`splatItems.${idx}.downloadFiles.${fi}.url`, "", { shouldDirty: true });
                    setValue(`splatItems.${idx}.downloadFiles.${fi}.sizeMb`, 0, { shouldDirty: true });
                    if (url) deferCleanup(propertyId, url);
                  }}
                  className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                >
                  差し替え
                </button>
              </div>
            ) : (
              <FileDropzone
                propertyId={propertyId}
                kind="zip"
                accept=".ply,.obj,.rad,.zip,.splat,.ksplat"
                label="この形式のファイルをアップロード"
                hint="PLY / RAD / OBJ など — 20 GB まで"
                onUploaded={(file) => {
                  setValue(
                    `splatItems.${idx}.downloadFiles.${fi}.url`,
                    new URL(file.url, window.location.origin).toString(),
                    { shouldDirty: true, shouldValidate: true },
                  );
                  setValue(
                    `splatItems.${idx}.downloadFiles.${fi}.sizeMb`,
                    Math.max(1, Math.round(file.size / 1024 / 1024)),
                    { shouldDirty: true },
                  );
                  // 形式名が未入力なら拡張子から自動セット。
                  const fmt = formatFromUrl(file.url);
                  if (fmt && !watch(`splatItems.${idx}.downloadFiles.${fi}.format`)) {
                    setValue(`splatItems.${idx}.downloadFiles.${fi}.format`, fmt, {
                      shouldDirty: true,
                    });
                  }
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 日付別バージョン管理（再スキャン等で一括ダウンロードZIPが更新された場合の
 * 履歴）。DownloadFilesEditor と同じ構造だが、区別軸が「形式」ではなく「日付」。
 * 価格差が無いため、購入者は購入履歴ページでどの日付でも自由にダウンロード
 * できる（ライセンスのような購入時の選択は不要）。
 */
function DownloadVersionsEditor({
  control,
  register,
  setValue,
  watch,
  propertyId,
  idx,
}: {
  control: Control<Property>;
  register: UseFormRegister<Property>;
  setValue: UseFormSetValue<Property>;
  watch: UseFormWatch<Property>;
  propertyId: string;
  idx: number;
}) {
  const fa = useFieldArray({ control, name: `splatItems.${idx}.downloadVersions` });
  return (
    <div className="border border-dashed border-accent/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="mono text-[11px] font-semibold tracking-[0.18em] uppercase text-accent">
          日付別バージョン管理（任意）
        </div>
        <button
          type="button"
          onClick={() => fa.append({ date: "", url: "", sizeMb: 0 })}
          className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-2 py-1 hover:border-accent hover:text-accent transition"
        >
          + 日付を追加
        </button>
      </div>
      <p className="text-[10px] text-muted">
        再スキャン等で一括ダウンロードZIPが更新された場合、旧バージョンを残したまま新しい日付のファイルを追加できます。
        購入者は購入履歴ページでどの日付のバージョンでも自由にダウンロード可能です。空欄なら上の単一ファイル(
        {watch("scannedAt") || "スキャン日未設定"}
        )を1バージョンとして使用。
      </p>
      {fa.fields.map((f, fi) => {
        const url = watch(`splatItems.${idx}.downloadVersions.${fi}.url`);
        const size = watch(`splatItems.${idx}.downloadVersions.${fi}.sizeMb`);
        return (
          <div key={f.id} className="border border-line p-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                {...register(`splatItems.${idx}.downloadVersions.${fi}.date`)}
                placeholder="YYYY-MM-DD"
                className={inputClass + " flex-1 min-w-[110px]"}
              />
              <input
                type="number"
                {...register(`splatItems.${idx}.downloadVersions.${fi}.sizeMb`, { valueAsNumber: true })}
                placeholder="MB"
                className={inputClass + " w-24"}
              />
              <button
                type="button"
                onClick={() => {
                  fa.remove(fi);
                  if (url) deferCleanup(propertyId, url);
                }}
                className="mono text-[12px] border border-line px-2 py-2 hover:border-red-400 hover:text-red-400 transition"
                aria-label="削除"
              >
                ×
              </button>
            </div>
            {url ? (
              <div className="flex items-center gap-2">
                <span className="mono text-[18px] text-green-400">●</span>
                <div className="flex-1 min-w-0">
                  <div className="mono text-[10px] truncate">{url}</div>
                  <div className="text-[10px] text-muted">{size || 0} MB</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setValue(`splatItems.${idx}.downloadVersions.${fi}.url`, "", { shouldDirty: true });
                    setValue(`splatItems.${idx}.downloadVersions.${fi}.sizeMb`, 0, { shouldDirty: true });
                    if (url) deferCleanup(propertyId, url);
                  }}
                  className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-1.5 hover:border-accent hover:text-accent transition"
                >
                  差し替え
                </button>
              </div>
            ) : (
              <FileDropzone
                propertyId={propertyId}
                kind="zip"
                accept=".ply,.obj,.rad,.zip,.splat,.ksplat"
                label="この日付のファイルをアップロード"
                hint="全形式まとめZIP等 — 20 GB まで"
                onUploaded={(file) => {
                  setValue(
                    `splatItems.${idx}.downloadVersions.${fi}.url`,
                    new URL(file.url, window.location.origin).toString(),
                    { shouldDirty: true, shouldValidate: true },
                  );
                  setValue(
                    `splatItems.${idx}.downloadVersions.${fi}.sizeMb`,
                    Math.max(1, Math.round(file.size / 1024 / 1024)),
                    { shouldDirty: true },
                  );
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Field({
  label,
  children,
  hint,
  error,
  required,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="block mono text-[11px] font-semibold tracking-[0.18em] uppercase text-neutral-600 mb-1.5">
        {label}
        {required && <span className="text-accent ml-1">*</span>}
      </span>
      {children}
      {hint && !error && (
        <span className="block text-[12px] text-neutral-500 mt-1">{hint}</span>
      )}
      {error && (
        <span className="block text-[11px] text-accent mt-1">{error}</span>
      )}
    </label>
  );
}

/**
 * ステップ内のセクション見出し。
 *
 * ⚠ 以前は 10px のシアン文字を1行置くだけで、罫線も余白もなかった。
 *   長いステップ（旧「仕様・設備」は3590px）の中で境目がまったく見えず、
 *   「どこからどこまでが同じ話か」が分からない状態だった（2026-07-30 の指摘）。
 *   上罫線＋見出し＋任意の補足で、スクロール中でも切れ目が分かるようにする。
 */
function SectionHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="pt-6 mt-2 border-t border-line">
      <div className="mono text-[10px] tracking-[0.28em] uppercase text-accent">
        {title}
      </div>
      {hint && (
        <p className="text-[11px] text-muted mt-1 leading-[1.7]">{hint}</p>
      )}
    </div>
  );
}

function StepCard({
  n,
  title,
  desc,
  children,
}: {
  n: string;
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border border-line p-7 space-y-5 bg-[#222]">
      <header>
        <div className="mono text-[10px] tracking-[0.32em] uppercase text-accent mb-1">
          STEP {n}
        </div>
        <h2 className="ui-section-title">{title}</h2>
        {desc && (
          <p className="text-[12px] text-muted mt-1 leading-[1.75]">{desc}</p>
        )}
      </header>
      <div className="space-y-5">{children}</div>
    </div>
  );
}

/**
 * 設備の有無の入力（1か所に集約。2026-09-20）。以前は「仕様・設備」と「利用条件」に分かれていて、公開ページでは
 * ひとつのアイコン欄なのに入力が2ステップにまたがり、抜け（トイレ・空調など）の原因になっていた。
 * 並びは公開ページのアイコン（property-amenities.tsx）と同じ。物件の種別に関わらず必ず出す。
 */
function AmenityToggles({ register }: { register: UseFormRegister<Property> }) {
  return (
    <div className="grid md:grid-cols-3 gap-5">
      <Toggle label="駐車可" register={register("parking")} note={register("amenityNotes.parking")} notePlaceholder="例: 3台・大型不可"  noteEn={register("amenityNotesEn.parking")} />
      <Toggle label="搬入口 大" register={register("loadingDock")} note={register("amenityNotes.loadingDock")} notePlaceholder="例: 2t車まで・EVあり"  noteEn={register("amenityNotesEn.loadingDock")} />
      <Toggle label="エレベーター あり" register={register("elevator")} note={register("amenityNotes.elevator")} notePlaceholder="例: 定員9名・間口80cm"  noteEn={register("amenityNotesEn.elevator")} />
      <Toggle label="防音あり" register={register("soundproofing")} note={register("amenityNotes.soundproofing")} notePlaceholder="例: 楽器可・深夜は不可"  noteEn={register("amenityNotesEn.soundproofing")} />
      <Toggle label="インターネット" register={register("hasInternet")} note={register("amenityNotes.hasInternet")} notePlaceholder="例: 光 1Gbps・Wi-Fi"  noteEn={register("amenityNotesEn.hasInternet")} />
      <Toggle label="空調 あり" register={register("airConditioning")} note={register("amenityNotes.airConditioning")} notePlaceholder="例: 各部屋・無音運転可"  noteEn={register("amenityNotesEn.airConditioning")} />
      <Toggle label="控室 あり" register={register("greenRoom")} note={register("amenityNotes.greenRoom")} notePlaceholder="例: 8畳・鏡台2"  noteEn={register("amenityNotesEn.greenRoom")} />
      <Toggle label="トイレ あり" register={register("restroom")} note={register("amenityNotes.restroom")} notePlaceholder="例: 男女別・2か所"  noteEn={register("amenityNotesEn.restroom")} />
      <Toggle label="喫煙所 あり" register={register("smokingArea")} note={register("amenityNotes.smokingArea")} notePlaceholder="例: 屋外・1F裏口"  noteEn={register("amenityNotesEn.smokingArea")} />
      <Toggle label="火気使用 可" register={register("fireAllowed")} note={register("amenityNotes.fireAllowed")} notePlaceholder="例: 要事前申請"  noteEn={register("amenityNotesEn.fireAllowed")} />
      <Toggle label="自然光あり" register={register("hasNaturalLight")} />
    </div>
  );
}

function Toggle({
  label,
  register,
  note,
  notePlaceholder,
  noteEn,
}: {
  label: string;
  register: ReturnType<ReturnType<typeof useForm<Property>>["register"]>;
  /** 設備の1行メモ（台数・回線速度など）。物件ページのアイコンの下に出る。 */
  note?: ReturnType<ReturnType<typeof useForm<Property>>["register"]>;
  notePlaceholder?: string;
  /** 同じメモの英語（2026-09-21）。空欄でよい＝公開申請のときに自動翻訳が埋める。 */
  noteEn?: ReturnType<ReturnType<typeof useForm<Property>>["register"]>;
}) {
  return (
    <div className="border border-line hover:border-ink transition">
      <label className="flex items-center gap-3 px-4 py-3 cursor-pointer">
        <input type="checkbox" {...register} className="accent-[#5ec8e8]" />
        <span className="text-[13px]">{label}</span>
      </label>
      {note && (
        <input
          type="text"
          maxLength={40}
          placeholder={notePlaceholder ?? "補足（1行）"}
          {...note}
          className="w-full border-t border-line bg-transparent px-4 py-2 text-[12px] placeholder:text-ink/35 focus:outline-none focus:bg-accent/5"
        />
      )}
      {noteEn && (
        <input
          type="text"
          maxLength={80}
          placeholder="EN（未記入でOK・公開申請時に自動翻訳）"
          {...noteEn}
          className="w-full border-t border-line bg-transparent px-4 py-2 text-[12px] text-muted placeholder:text-ink/25 focus:outline-none focus:bg-accent/5"
        />
      )}
    </div>
  );
}

function StatusPill({ status, stage, ready = false }: { status: Property["status"]; stage?: PublishStage; ready?: boolean }) {
  const cls =
    stage === "review"
      ? "border border-accent text-accent"
      : status === "published"
      ? "bg-accent text-bg"
      : status === "draft"
        ? "bg-[#222] text-ink"
        : "bg-[#111] text-muted";
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap px-2 py-1 mono text-[9px] tracking-[0.22em] uppercase ${cls}`}
    >
      {PUBLISH_DISPLAY_LABEL[publishDisplayStage({ status, publishRequestedAt: stage === "review" ? "2026-09-21T00:00:00.000Z" : null }, ready)]}
    </span>
  );
}

function TagsEditor({
  values,
  onAdd,
  onRemove,
}: {
  values: string[] | undefined;
  onAdd: (v: string) => void;
  onRemove: (i: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="border border-line p-3 bg-[#141414]">
      <div className="flex flex-wrap gap-2 mb-2">
        {(values ?? []).map((t, i) => (
          <span
            key={`${t}-${i}`}
            className="inline-flex items-center gap-1 mono text-[10px] tracking-[0.18em] uppercase border border-line px-2 py-1"
          >
            {t}
            <button
              type="button"
              onClick={() => onRemove(i)}
              className="opacity-50 hover:opacity-100 hover:text-accent"
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        type="text"
        placeholder="タグを入力して Enter"
        className="w-full bg-transparent text-[13px] focus:outline-none mono"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const v = inputRef.current?.value.trim();
            if (v) {
              onAdd(v);
              if (inputRef.current) inputRef.current.value = "";
            }
          }
        }}
      />
    </div>
  );
}

function CoordsInput({
  value,
  onChange,
}: {
  value: { lat: number; lng: number } | null | undefined;
  onChange: (v: { lat: number; lng: number } | null) => void;
}) {
  const [paste, setPaste] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);

  const handleParse = async () => {
    setResolveErr(null);
    const parsed = parseCoordsFromInput(paste);
    if (parsed) {
      onChange(parsed);
      return;
    }
    const q = paste.trim();
    if (q.length < 2) {
      setResolveErr("住所・地名、Google Maps の URL、または座標を入力してください");
      return;
    }
    // 住所/地名・短縮URL ともサーバー側で解決（GSI住所検索 → Nominatim、URLはリダイレクト解決）。
    setResolving(true);
    try {
      const res = await fetch("/api/admin/resolve-maps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: q }),
      });
      const data = (await res.json()) as {
        coords?: { lat: number; lng: number };
        error?: string;
      };
      if (res.ok && data.coords) {
        onChange(data.coords);
        setResolveErr(null);
      } else {
        setResolveErr(data.error || "座標を取得できませんでした");
      }
    } catch {
      setResolveErr("通信エラーが発生しました");
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <input
          type="number"
          step="any"
          value={value?.lat ?? ""}
          onChange={(e) => {
            const lat = e.target.value === "" ? null : Number(e.target.value);
            const lng = value?.lng ?? 0;
            if (lat === null && (value?.lng === undefined)) onChange(null);
            else if (lat !== null && !Number.isNaN(lat))
              onChange({ lat, lng });
          }}
          className={inputClass}
          placeholder="lat (35.6580)"
        />
        <input
          type="number"
          step="any"
          value={value?.lng ?? ""}
          onChange={(e) => {
            const lng = e.target.value === "" ? null : Number(e.target.value);
            const lat = value?.lat ?? 0;
            if (lng === null && (value?.lat === undefined)) onChange(null);
            else if (lng !== null && !Number.isNaN(lng))
              onChange({ lat, lng });
          }}
          className={inputClass}
          placeholder="lng (139.7016)"
        />
        <button
          type="button"
          onClick={() => onChange(null)}
          className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-2 hover:border-accent hover:text-accent transition"
        >
          クリア
        </button>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={paste}
          onChange={(e) => {
            setPaste(e.target.value);
            const parsed = parseCoordsFromInput(e.target.value);
            if (parsed) {
              onChange(parsed);
            }
          }}
          placeholder="日本の住所 / Google Maps URL（共有・短縮可）/ 座標 をペースト → 解析"
          className={inputClass}
        />
        <button
          type="button"
          onClick={handleParse}
          disabled={resolving}
          className="mono text-[10px] tracking-[0.22em] uppercase border border-line px-3 py-2 hover:border-accent hover:text-accent transition whitespace-nowrap disabled:opacity-40 disabled:cursor-wait"
        >
          {resolving ? "解析中…" : "解析"}
        </button>
      </div>

      {resolveErr && (
        <div className="mono text-[10px] text-red-400">{resolveErr}</div>
      )}

      {value && (
        <div className="mono text-[10px] text-muted">
          現在の座標: {value.lat.toFixed(4)}, {value.lng.toFixed(4)} —{" "}
          <a
            href={`https://www.google.com/maps?q=${value.lat},${value.lng}`}
            target="_blank"
            rel="noopener"
            className="text-accent hover:underline"
          >
            Google Maps で確認 ↗
          </a>
        </div>
      )}
    </div>
  );
}

function Checklist({ data }: { data: Property }) {
  const checks = [
    { ok: data.title.length >= 2, label: "物件名" },
    { ok: data.summary.length >= 10, label: "サマリー (10 文字以上)" },
    { ok: data.city.length > 0, label: "市区町村" },
    {
      ok: data.permitRequired || data.hourlyPrice > 0,
      label: data.permitRequired ? "料金（許可制のため入力不要）" : "料金（未入力なら「お問い合わせください」表示）",
    },
    {
      ok: !!data.cover.src && (/^https?:\/\//.test(data.cover.src) || data.cover.src.startsWith("/")),
      label: "カバー画像 URL",
    },
    {
      ok:
        (!!data.splatUrl && (/^https?:\/\//.test(data.splatUrl) || data.splatUrl.startsWith("/"))) ||
        (data.splatItems ?? []).some(
          (it) => !!it.splatUrl && (/^https?:\/\//.test(it.splatUrl) || it.splatUrl.startsWith("/")),
        ),
      label: "3DGS データ",
    },
  ];
  const allOk = checks.every((c) => c.ok);
  return (
    <div>
      <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-60 mb-2">
        Publish checklist
      </div>
      <ul className="space-y-1.5 text-[13px]">
        {checks.map((c, i) => (
          <li
            key={i}
            className={`flex items-center gap-2 ${c.ok ? "text-ink" : "text-muted"}`}
          >
            <span
              className={`inline-block w-4 text-center ${c.ok ? "text-accent" : "opacity-40"}`}
            >
              {c.ok ? "✓" : "○"}
            </span>
            {c.label}
          </li>
        ))}
      </ul>
      <div
        className={`mt-3 mono text-[10px] tracking-[0.24em] uppercase ${
          allOk ? "text-accent" : "text-muted"
        }`}
      >
        {allOk ? "▸ 公開準備 OK" : "▸ 未入力の必須項目があります"}
      </div>
    </div>
  );
}

// DATA_SALE_PRICE の規模別推奨価格と揃えておくプリセット一覧。
// 0 = 無料配布（会員登録さえすればダウンロード可、Stripe を経由せず即時完了）。
const SALE_PRICE_PRESETS = [
  0, 50000, 100000, 150000, 200000, 250000, 300000, 400000, 500000, 800000, 1200000,
] as const;

/**
 * 販売ライセンスの複数選択エディタ。ライセンス区分ごとにチェックボックスで
 * 有効/無効を選び、拡張価格は標準価格の2倍として表示する。
 * downloadFiles(マルチ形式ダウンロード)と同じ「配列を直接 setValue で
 * 追加/削除」パターン。空配列のまま保存すると、購入APIは resolveLicenseOptions()
 * によりレガシー単一フィールド(splatItems.${idx}.license/salePrice)へ自動
 * フォールバックするため、少なくとも内部的には壊れないが、UI上は1つ以上の
 * 選択を促す。
 */
function LicenseOptionsEditor({
  idx,
  watch,
  setValue,
}: {
  idx: number;
  watch: UseFormWatch<Property>;
  setValue: UseFormSetValue<Property>;
}) {
  const options = applyExtendedLicensePricing(watch(`splatItems.${idx}.licenseOptions`) || []);
  const hasStandard = options.some((o) => o.license === "standard");

  const toggle = (license: DataLicense, checked: boolean) => {
    const next = checked
      ? [...options, { license, price: 0 }]
      : options.filter((o) => o.license !== license);
    setValue(`splatItems.${idx}.licenseOptions`, applyExtendedLicensePricing(next), { shouldDirty: true });
  };

  const setPrice = (license: DataLicense, price: number) => {
    setValue(
      `splatItems.${idx}.licenseOptions`,
      applyExtendedLicensePricing(options.map((o) => (o.license === license ? { ...o, price } : o))),
      { shouldDirty: true },
    );
  };

  const hasEditorial = options.some((o) => o.license === "editorial");

  return (
    <div className="space-y-3">
      {DATA_LICENSES.map((license) => {
        const opt = options.find((o) => o.license === license);
        return (
          <div key={license} className="flex flex-wrap items-start gap-3 border-b border-line/30 pb-2.5 last:border-0 last:pb-0">
            <label className="flex items-start gap-2.5 min-w-[240px] flex-1 cursor-pointer">
              <input
                type="checkbox"
                checked={!!opt}
                onChange={(e) => toggle(license, e.target.checked)}
                className="w-4 h-4 accent-accent mt-0.5 shrink-0"
              />
              <span>
                <span className="text-[12.5px] font-medium block">
                  {DATA_LICENSE_LABEL[license]}
                </span>
                <span className="text-[10.5px] text-muted">{DATA_LICENSE_DESC[license]}</span>
              </span>
            </label>
            {opt && license === "editorial" ? (
              <div className="text-right text-[12px]">
                <span className="mono">無料</span>
                <p className="text-[11px] text-muted">エディトリアルは常に無料（固定）</p>
              </div>
            ) : opt && license === "extended" ? (
              <div className="text-right text-[12px]">
                <span className="mono">¥{opt.price.toLocaleString("ja-JP")}</span>
                <p className="text-[11px] text-muted">
                  {hasStandard ? "標準価格の2倍（自動）" : "標準ライセンスを選ぶと価格の2倍に自動設定"}
                </p>
              </div>
            ) : opt && license === "indie" ? (
              <div className="text-right">
                <SalePriceInput
                  value={opt.price}
                  onChange={(v) => setPrice(license, v)}
                />
                {suggestIndiePrice(options) !== null && (
                  <button
                    type="button"
                    onClick={() => setPrice(license, suggestIndiePrice(options)!)}
                    className="mt-1 text-[11px] text-muted underline hover:text-accent"
                  >
                    目安: 標準の1/20 ＝ ¥{suggestIndiePrice(options)!.toLocaleString("ja-JP")}（クリックで入力）
                  </button>
                )}
              </div>
            ) : opt && (
              <SalePriceInput
                value={opt.price}
                onChange={(v) => setPrice(license, v)}
              />
            )}
          </div>
        );
      })}
      {hasEditorial && (
        <Field
          label="権利表記（エディトリアル利用時・公開に必須）"
          hint="ニュース・報道等での利用に必要な権利者クレジット表記。例:「Photo: ロケハン3D」「© 渋谷区」等。"
        >
          <input
            value={watch(`splatItems.${idx}.editorialRightsCredit`) || ""}
            onChange={(e) =>
              setValue(`splatItems.${idx}.editorialRightsCredit`, e.target.value, { shouldDirty: true })
            }
            className="w-full bg-white text-[#111] border border-neutral-300 px-3 py-2.5 text-[15px] font-medium focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/25 transition mono placeholder:text-[#9aa0a6] placeholder:font-normal"
            placeholder="例: Photo courtesy of ロケハン3D"
          />
        </Field>
      )}
      {options.length === 0 && (
        <p className="text-[11px] text-muted">
          未選択の場合、上の「デフォルト価格・デフォルトライセンス区分」がそのまま使われます。
        </p>
      )}
    </div>
  );
}

function SalePriceInput({
  value,
  onChange,
}: {
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const isPreset = value != null && (SALE_PRICE_PRESETS as readonly number[]).includes(value);
  const [mode, setMode] = useState<"preset" | "custom">(isPreset || !value ? "preset" : "custom");

  return (
    <div className="flex gap-2 items-start">
      <select
        value={mode === "custom" ? "__custom__" : String(value ?? "")}
        onChange={(e) => {
          if (e.target.value === "__custom__") {
            setMode("custom");
          } else {
            setMode("preset");
            onChange(Number(e.target.value));
          }
        }}
        className={inputClass + " max-w-[220px]"}
      >
        <option value="">-- 選択 --</option>
        {SALE_PRICE_PRESETS.map((p) => (
          <option key={p} value={p}>
            {p === 0 ? "無料（¥0・要ログイン）" : `¥${p.toLocaleString()}`}
          </option>
        ))}
        <option value="__custom__">カスタム金額</option>
      </select>
      {mode === "custom" && (
        <input
          type="number"
          value={value ?? ""}
          // min={0} はHTML上のヒントに過ぎず負数の入力自体は防げない。
          // クランプしないと保存時に propertySchema の salePrice.min(0) で
          // 弾かれ、生のZodエラーがそのまま表示される事故になる。
          onChange={(e) => onChange(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
          className={inputClass + " max-w-[180px]"}
          min={0}
          placeholder="金額を入力"
        />
      )}
    </div>
  );
}

/** ISO → "YYYY-MM-DD"（JST日付）。無料期間の日付入力プリフィル用。 */
function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const jst = new Date(d.getTime() + 9 * 3600 * 1000);
  return jst.toISOString().slice(0, 10);
}

const FREE_PERIOD_STATUS_LABEL: Record<"off" | "pending" | "active" | "concluded", string> = {
  off: "無効",
  pending: "開始待ち",
  active: "実施中（¥0）",
  concluded: "終了済み",
};

/**
 * 3Dデータ販売の限定無料期間 — 物件単位ではなく**3DGSアイテム単位**の設定
 * （旧: admin/gift-codes の全物件共通トグル。同一物件内でもデータごとに
 * キャンペーン時期が違うケースに対応するため、アイテムごとに持つ設計へ変更）。
 * チェックを入れると設定パネルが開く。日付は JST の日付として解釈し、
 * settings-actions.ts の旧実装と同じ T00:00:00+09:00 / T23:59:59+09:00 の
 * アンカリングで ISO に変換する。
 */
function FreePeriodItemEditor({
  value,
  onChange,
}: {
  value: DataSaleFreePeriod;
  onChange: (v: DataSaleFreePeriod) => void;
}) {
  // ここも hydration mismatch 回避のため、現在時刻ベースの状態表示は
  // マウント後のみ描画する（fmtLocalDateTime 等と同じ理由・上のコメント参照）。
  const [mounted, setMounted] = useState(false);
  // ⚠ react-hooks/set-state-in-effect はここでは誤検知。
  //    現在時刻に依存する表示をサーバー描画と一致させられないため、
  //    マウント後にだけ描画する。この setState は effect にしか置けない。
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const v = value ?? { enabled: false, startAt: null, endAt: null, note: "", afterEnd: "revert_to_price" as const };
  const status = mounted ? dataSalePeriodStatus(v, new Date().toISOString()) : null;

  return (
    <div className="border-t border-line/40 pt-3 mt-3">
      <label className="flex items-center gap-3 cursor-pointer mb-3">
        <input
          type="checkbox"
          checked={v.enabled}
          onChange={(e) => onChange({ ...v, enabled: e.target.checked })}
          className="w-4 h-4 accent-accent"
        />
        <span className="text-[11px] mono tracking-[0.14em] uppercase opacity-70">
          このデータの限定無料期間を有効にする
        </span>
        {mounted && v.enabled && status && (
          <span
            className={`mono text-[9px] tracking-[0.14em] uppercase border px-1.5 py-0.5 ${
              status === "active"
                ? "border-green-400/40 text-green-400"
                : status === "concluded"
                  ? "border-amber-400/40 text-amber-400"
                  : "border-line text-muted"
            }`}
          >
            {FREE_PERIOD_STATUS_LABEL[status]}
          </span>
        )}
      </label>

      {v.enabled && (
        <div className="space-y-3 pl-7">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="開始日（任意・空＝即時）" hint="">
              <input
                type="date"
                value={toDateInputValue(v.startAt)}
                onChange={(e) => {
                  const raw = e.target.value;
                  onChange({ ...v, startAt: raw ? new Date(`${raw}T00:00:00+09:00`).toISOString() : null });
                }}
                className={inputClass}
              />
            </Field>
            <Field label="終了日（任意・空＝無期限）" hint="">
              <input
                type="date"
                value={toDateInputValue(v.endAt)}
                onChange={(e) => {
                  const raw = e.target.value;
                  onChange({ ...v, endAt: raw ? new Date(`${raw}T23:59:59+09:00`).toISOString() : null });
                }}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="終了日を過ぎたらどうする？" hint="終了日を設定していない場合はこの項目は使われません（無期限に無料のまま）。">
            <select
              value={v.afterEnd}
              onChange={(e) => onChange({ ...v, afterEnd: e.target.value as DataSaleFreePeriod["afterEnd"] })}
              className={inputClass}
            >
              {AFTER_FREE_PERIOD_ACTIONS.map((a) => (
                <option key={a} value={a}>{AFTER_FREE_PERIOD_LABEL[a]}</option>
              ))}
            </select>
          </Field>
          <Field label="メモ（任意・キャンペーン名など）" hint="">
            <input
              type="text"
              value={v.note}
              maxLength={200}
              onChange={(e) => onChange({ ...v, note: e.target.value })}
              className={inputClass}
              placeholder="例: ローンチ記念 このデータのみ無料"
            />
          </Field>
        </div>
      )}
    </div>
  );
}

// ISO文字列をローカル(JST)の "YYYY-MM-DD HH:mm" に整形する。
// getHours() 等はローカルTZ依存なので、必ずクライアント側マウント後にのみ呼ぶこと
// （SSRのUTC結果と食い違うと hydration mismatch=React #418 になる）。
function fmtLocalDateTime(dt: string | undefined | null): string {
  if (!dt) return "";
  try {
    const d = new Date(dt);
    if (Number.isNaN(d.getTime())) return String(dt);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return String(dt);
  }
}

function parseCoordsFromInput(input: string): { lat: number; lng: number } | null {
  const s = input.trim();
  if (!s) return null;
  // Google Maps URL: /@lat,lng or ?q=lat,lng or /place/.../@lat,lng
  const urlMatch = s.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/) ||
    s.match(/[?&]q=(-?\d+\.?\d*),(-?\d+\.?\d*)/) ||
    s.match(/maps\/place\/[^/]*\/(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (urlMatch) {
    const lat = Number(urlMatch[1]);
    const lng = Number(urlMatch[2]);
    if (!Number.isNaN(lat) && !Number.isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng };
    }
  }
  // Plain coords: "35.6580, 139.7016"
  const coordMatch = s.match(/(-?\d+\.?\d*)[\s,]+(-?\d+\.?\d*)/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (!Number.isNaN(lat) && !Number.isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function generateDescriptionDraft(d: Record<string, unknown>): string {
  const title = String(d.title || "");
  const category = String(d.category || "");
  const studioType = String(d.studioType || "");
  const city = String(d.city || "");
  const prefecture = String(d.prefecture || "");
  const capacity = Number(d.capacity) || 0;
  const floorArea = Number(d.floorAreaSqm) || 0;
  const ceiling = Number(d.ceilingHeightM) || 0;
  const power = String(d.powerVoltage || "");
  const hasLight = d.hasNaturalLight;
  const parking = d.parking;
  const dock = d.loadingDock;
  const tags = Array.isArray(d.tags) ? d.tags : [];
  const hourlyPrice = Number(d.hourlyPrice) || 0;
  const dailyPrice = Number(d.dailyPrice) || 0;
  const priceType = String(d.priceType || "hourly");
  const contactWebsite = String(d.contactWebsite || "");

  if (!title && !category) return "";

  const lines: string[] = [];
  const loc = [prefecture, city].filter(Boolean).join("");
  const typeName = studioType || category || "スタジオ";

  // ── 概要セクション ──
  lines.push("【概要】");
  if (title) {
    lines.push(`${title}は、${loc ? loc + "に位置する" : ""}${typeName}です。`);
  } else if (loc) {
    lines.push(`${loc}に位置する${typeName}。`);
  }
  if (tags.length) {
    lines.push(`特徴: ${tags.join("・")}`);
  }
  lines.push("");

  // ── スペック・設備セクション（入力された実データのみ。誇張表現は付けない） ──
  lines.push("【スペック・設備】");
  const specs: string[] = [];
  if (floorArea) specs.push(`床面積 ${floorArea}㎡`);
  if (ceiling) specs.push(`天井高 ${ceiling}m`);
  if (capacity) specs.push(`最大収容 ${capacity}名`);
  if (specs.length) lines.push(specs.join(" ／ "));

  const features: string[] = [];
  if (hasLight) features.push("自然光あり");
  if (parking) features.push("駐車場あり");
  if (dock) features.push("大型搬入口あり");
  if (power) features.push(`電源 ${power}`);
  if (features.length) lines.push(features.join(" ／ "));
  lines.push("");

  // 【特色・強み】【制作利用実績】等の自動文は、物件と無関係に毎回挿入され
  // 誇張・虚偽になり得るため生成しない。特色は上のタグ・設備（実データ）で表す。
  // 3DGS の一般説明も全物件共通で自明なため生成しない。

  // ── 料金 セクション ──
  if (priceType === "free") {
    lines.push("【料金目安】");
    lines.push("使用料無料。");
    lines.push("");
  } else if (priceType === "flat") {
    if (hourlyPrice > 0) {
      lines.push("【料金目安】");
      lines.push(`撮影許可 ¥${hourlyPrice.toLocaleString()}（時間に関わらず一定）`);
      lines.push("");
    }
  } else if (hourlyPrice > 0 || dailyPrice > 0) {
    lines.push("【料金目安】");
    if (hourlyPrice > 0) lines.push(`時間利用: ¥${hourlyPrice.toLocaleString()}/hr〜`);
    if (dailyPrice > 0) lines.push(`日貸し: ¥${dailyPrice.toLocaleString()}/日〜`);
    lines.push("※ 撮影内容・規模により変動します。詳細はお問い合わせください。");
    lines.push("");
  }

  // ── 問い合わせ誘導 ──
  lines.push("【お問い合わせ】");
  lines.push("ご利用検討・空き確認・お見積もりはお気軽にお問い合わせください。");
  if (contactWebsite) lines.push(`HP: ${contactWebsite}`);

  return lines.join("\n");
}
