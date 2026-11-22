(() => {
  // node_modules/@firebase/util/dist/postinstall.mjs
  var getDefaultsFromPostinstall = () => void 0;

  // node_modules/@firebase/util/dist/index.esm.js
  var stringToByteArray$1 = function(str) {
    const out = [];
    let p = 0;
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 128) {
        out[p++] = c;
      } else if (c < 2048) {
        out[p++] = c >> 6 | 192;
        out[p++] = c & 63 | 128;
      } else if ((c & 64512) === 55296 && i + 1 < str.length && (str.charCodeAt(i + 1) & 64512) === 56320) {
        c = 65536 + ((c & 1023) << 10) + (str.charCodeAt(++i) & 1023);
        out[p++] = c >> 18 | 240;
        out[p++] = c >> 12 & 63 | 128;
        out[p++] = c >> 6 & 63 | 128;
        out[p++] = c & 63 | 128;
      } else {
        out[p++] = c >> 12 | 224;
        out[p++] = c >> 6 & 63 | 128;
        out[p++] = c & 63 | 128;
      }
    }
    return out;
  };
  var byteArrayToString = function(bytes) {
    const out = [];
    let pos = 0, c = 0;
    while (pos < bytes.length) {
      const c1 = bytes[pos++];
      if (c1 < 128) {
        out[c++] = String.fromCharCode(c1);
      } else if (c1 > 191 && c1 < 224) {
        const c2 = bytes[pos++];
        out[c++] = String.fromCharCode((c1 & 31) << 6 | c2 & 63);
      } else if (c1 > 239 && c1 < 365) {
        const c2 = bytes[pos++];
        const c3 = bytes[pos++];
        const c4 = bytes[pos++];
        const u = ((c1 & 7) << 18 | (c2 & 63) << 12 | (c3 & 63) << 6 | c4 & 63) - 65536;
        out[c++] = String.fromCharCode(55296 + (u >> 10));
        out[c++] = String.fromCharCode(56320 + (u & 1023));
      } else {
        const c2 = bytes[pos++];
        const c3 = bytes[pos++];
        out[c++] = String.fromCharCode((c1 & 15) << 12 | (c2 & 63) << 6 | c3 & 63);
      }
    }
    return out.join("");
  };
  var base64 = {
    /**
     * Maps bytes to characters.
     */
    byteToCharMap_: null,
    /**
     * Maps characters to bytes.
     */
    charToByteMap_: null,
    /**
     * Maps bytes to websafe characters.
     * @private
     */
    byteToCharMapWebSafe_: null,
    /**
     * Maps websafe characters to bytes.
     * @private
     */
    charToByteMapWebSafe_: null,
    /**
     * Our default alphabet, shared between
     * ENCODED_VALS and ENCODED_VALS_WEBSAFE
     */
    ENCODED_VALS_BASE: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
    /**
     * Our default alphabet. Value 64 (=) is special; it means "nothing."
     */
    get ENCODED_VALS() {
      return this.ENCODED_VALS_BASE + "+/=";
    },
    /**
     * Our websafe alphabet.
     */
    get ENCODED_VALS_WEBSAFE() {
      return this.ENCODED_VALS_BASE + "-_.";
    },
    /**
     * Whether this browser supports the atob and btoa functions. This extension
     * started at Mozilla but is now implemented by many browsers. We use the
     * ASSUME_* variables to avoid pulling in the full useragent detection library
     * but still allowing the standard per-browser compilations.
     *
     */
    HAS_NATIVE_SUPPORT: typeof atob === "function",
    /**
     * Base64-encode an array of bytes.
     *
     * @param input An array of bytes (numbers with
     *     value in [0, 255]) to encode.
     * @param webSafe Boolean indicating we should use the
     *     alternative alphabet.
     * @return The base64 encoded string.
     */
    encodeByteArray(input, webSafe) {
      if (!Array.isArray(input)) {
        throw Error("encodeByteArray takes an array as a parameter");
      }
      this.init_();
      const byteToCharMap = webSafe ? this.byteToCharMapWebSafe_ : this.byteToCharMap_;
      const output = [];
      for (let i = 0; i < input.length; i += 3) {
        const byte1 = input[i];
        const haveByte2 = i + 1 < input.length;
        const byte2 = haveByte2 ? input[i + 1] : 0;
        const haveByte3 = i + 2 < input.length;
        const byte3 = haveByte3 ? input[i + 2] : 0;
        const outByte1 = byte1 >> 2;
        const outByte2 = (byte1 & 3) << 4 | byte2 >> 4;
        let outByte3 = (byte2 & 15) << 2 | byte3 >> 6;
        let outByte4 = byte3 & 63;
        if (!haveByte3) {
          outByte4 = 64;
          if (!haveByte2) {
            outByte3 = 64;
          }
        }
        output.push(byteToCharMap[outByte1], byteToCharMap[outByte2], byteToCharMap[outByte3], byteToCharMap[outByte4]);
      }
      return output.join("");
    },
    /**
     * Base64-encode a string.
     *
     * @param input A string to encode.
     * @param webSafe If true, we should use the
     *     alternative alphabet.
     * @return The base64 encoded string.
     */
    encodeString(input, webSafe) {
      if (this.HAS_NATIVE_SUPPORT && !webSafe) {
        return btoa(input);
      }
      return this.encodeByteArray(stringToByteArray$1(input), webSafe);
    },
    /**
     * Base64-decode a string.
     *
     * @param input to decode.
     * @param webSafe True if we should use the
     *     alternative alphabet.
     * @return string representing the decoded value.
     */
    decodeString(input, webSafe) {
      if (this.HAS_NATIVE_SUPPORT && !webSafe) {
        return atob(input);
      }
      return byteArrayToString(this.decodeStringToByteArray(input, webSafe));
    },
    /**
     * Base64-decode a string.
     *
     * In base-64 decoding, groups of four characters are converted into three
     * bytes.  If the encoder did not apply padding, the input length may not
     * be a multiple of 4.
     *
     * In this case, the last group will have fewer than 4 characters, and
     * padding will be inferred.  If the group has one or two characters, it decodes
     * to one byte.  If the group has three characters, it decodes to two bytes.
     *
     * @param input Input to decode.
     * @param webSafe True if we should use the web-safe alphabet.
     * @return bytes representing the decoded value.
     */
    decodeStringToByteArray(input, webSafe) {
      this.init_();
      const charToByteMap = webSafe ? this.charToByteMapWebSafe_ : this.charToByteMap_;
      const output = [];
      for (let i = 0; i < input.length; ) {
        const byte1 = charToByteMap[input.charAt(i++)];
        const haveByte2 = i < input.length;
        const byte2 = haveByte2 ? charToByteMap[input.charAt(i)] : 0;
        ++i;
        const haveByte3 = i < input.length;
        const byte3 = haveByte3 ? charToByteMap[input.charAt(i)] : 64;
        ++i;
        const haveByte4 = i < input.length;
        const byte4 = haveByte4 ? charToByteMap[input.charAt(i)] : 64;
        ++i;
        if (byte1 == null || byte2 == null || byte3 == null || byte4 == null) {
          throw new DecodeBase64StringError();
        }
        const outByte1 = byte1 << 2 | byte2 >> 4;
        output.push(outByte1);
        if (byte3 !== 64) {
          const outByte2 = byte2 << 4 & 240 | byte3 >> 2;
          output.push(outByte2);
          if (byte4 !== 64) {
            const outByte3 = byte3 << 6 & 192 | byte4;
            output.push(outByte3);
          }
        }
      }
      return output;
    },
    /**
     * Lazy static initialization function. Called before
     * accessing any of the static map variables.
     * @private
     */
    init_() {
      if (!this.byteToCharMap_) {
        this.byteToCharMap_ = {};
        this.charToByteMap_ = {};
        this.byteToCharMapWebSafe_ = {};
        this.charToByteMapWebSafe_ = {};
        for (let i = 0; i < this.ENCODED_VALS.length; i++) {
          this.byteToCharMap_[i] = this.ENCODED_VALS.charAt(i);
          this.charToByteMap_[this.byteToCharMap_[i]] = i;
          this.byteToCharMapWebSafe_[i] = this.ENCODED_VALS_WEBSAFE.charAt(i);
          this.charToByteMapWebSafe_[this.byteToCharMapWebSafe_[i]] = i;
          if (i >= this.ENCODED_VALS_BASE.length) {
            this.charToByteMap_[this.ENCODED_VALS_WEBSAFE.charAt(i)] = i;
            this.charToByteMapWebSafe_[this.ENCODED_VALS.charAt(i)] = i;
          }
        }
      }
    }
  };
  var DecodeBase64StringError = class extends Error {
    constructor() {
      super(...arguments);
      this.name = "DecodeBase64StringError";
    }
  };
  var base64Encode = function(str) {
    const utf8Bytes = stringToByteArray$1(str);
    return base64.encodeByteArray(utf8Bytes, true);
  };
  var base64urlEncodeWithoutPadding = function(str) {
    return base64Encode(str).replace(/\./g, "");
  };
  var base64Decode = function(str) {
    try {
      return base64.decodeString(str, true);
    } catch (e) {
      console.error("base64Decode failed: ", e);
    }
    return null;
  };
  function deepCopy(value) {
    return deepExtend(void 0, value);
  }
  function deepExtend(target, source) {
    if (!(source instanceof Object)) {
      return source;
    }
    switch (source.constructor) {
      case Date:
        const dateValue = source;
        return new Date(dateValue.getTime());
      case Object:
        if (target === void 0) {
          target = {};
        }
        break;
      case Array:
        target = [];
        break;
      default:
        return source;
    }
    for (const prop in source) {
      if (!source.hasOwnProperty(prop) || !isValidKey(prop)) {
        continue;
      }
      target[prop] = deepExtend(target[prop], source[prop]);
    }
    return target;
  }
  function isValidKey(key) {
    return key !== "__proto__";
  }
  function getGlobal() {
    if (typeof self !== "undefined") {
      return self;
    }
    if (typeof window !== "undefined") {
      return window;
    }
    if (typeof global !== "undefined") {
      return global;
    }
    throw new Error("Unable to locate global object.");
  }
  var getDefaultsFromGlobal = () => getGlobal().__FIREBASE_DEFAULTS__;
  var getDefaultsFromEnvVariable = () => {
    if (typeof process === "undefined" || typeof process.env === "undefined") {
      return;
    }
    const defaultsJsonString = process.env.__FIREBASE_DEFAULTS__;
    if (defaultsJsonString) {
      return JSON.parse(defaultsJsonString);
    }
  };
  var getDefaultsFromCookie = () => {
    if (typeof document === "undefined") {
      return;
    }
    let match;
    try {
      match = document.cookie.match(/__FIREBASE_DEFAULTS__=([^;]+)/);
    } catch (e) {
      return;
    }
    const decoded = match && base64Decode(match[1]);
    return decoded && JSON.parse(decoded);
  };
  var getDefaults = () => {
    try {
      return getDefaultsFromPostinstall() || getDefaultsFromGlobal() || getDefaultsFromEnvVariable() || getDefaultsFromCookie();
    } catch (e) {
      console.info(`Unable to get __FIREBASE_DEFAULTS__ due to: ${e}`);
      return;
    }
  };
  var getDefaultAppConfig = () => getDefaults()?.config;
  var Deferred = class {
    constructor() {
      this.reject = () => {
      };
      this.resolve = () => {
      };
      this.promise = new Promise((resolve, reject) => {
        this.resolve = resolve;
        this.reject = reject;
      });
    }
    /**
     * Our API internals are not promisified and cannot because our callback APIs have subtle expectations around
     * invoking promises inline, which Promises are forbidden to do. This method accepts an optional node-style callback
     * and returns a node-style callback which will resolve or reject the Deferred's promise.
     */
    wrapCallback(callback) {
      return (error, value) => {
        if (error) {
          this.reject(error);
        } else {
          this.resolve(value);
        }
        if (typeof callback === "function") {
          this.promise.catch(() => {
          });
          if (callback.length === 1) {
            callback(error);
          } else {
            callback(error, value);
          }
        }
      };
    }
  };
  function isIndexedDBAvailable() {
    try {
      return typeof indexedDB === "object";
    } catch (e) {
      return false;
    }
  }
  function validateIndexedDBOpenable() {
    return new Promise((resolve, reject) => {
      try {
        let preExist = true;
        const DB_CHECK_NAME = "validate-browser-context-for-indexeddb-analytics-module";
        const request = self.indexedDB.open(DB_CHECK_NAME);
        request.onsuccess = () => {
          request.result.close();
          if (!preExist) {
            self.indexedDB.deleteDatabase(DB_CHECK_NAME);
          }
          resolve(true);
        };
        request.onupgradeneeded = () => {
          preExist = false;
        };
        request.onerror = () => {
          reject(request.error?.message || "");
        };
      } catch (error) {
        reject(error);
      }
    });
  }
  var ERROR_NAME = "FirebaseError";
  var FirebaseError = class _FirebaseError extends Error {
    constructor(code, message, customData) {
      super(message);
      this.code = code;
      this.customData = customData;
      this.name = ERROR_NAME;
      Object.setPrototypeOf(this, _FirebaseError.prototype);
      if (Error.captureStackTrace) {
        Error.captureStackTrace(this, ErrorFactory.prototype.create);
      }
    }
  };
  var ErrorFactory = class {
    constructor(service, serviceName, errors) {
      this.service = service;
      this.serviceName = serviceName;
      this.errors = errors;
    }
    create(code, ...data) {
      const customData = data[0] || {};
      const fullCode = `${this.service}/${code}`;
      const template = this.errors[code];
      const message = template ? replaceTemplate(template, customData) : "Error";
      const fullMessage = `${this.serviceName}: ${message} (${fullCode}).`;
      const error = new FirebaseError(fullCode, fullMessage, customData);
      return error;
    }
  };
  function replaceTemplate(template, data) {
    try {
      let ptr = 0;
      let result = "";
      while (ptr < template.length) {
        const start = template.indexOf("{$", ptr);
        if (start === -1) {
          result += template.substring(ptr);
          break;
        }
        const end = template.indexOf("}", start + 2);
        if (end === -1) {
          result += template.substring(ptr);
          break;
        }
        const key = template.substring(start + 2, end);
        const value = data[key];
        result += template.substring(ptr, start) + (value != null ? String(value) : `<${key}?>`);
        ptr = end + 1;
      }
      return result;
    } catch (e) {
      return template;
    }
  }
  function deepEqual(a, b) {
    if (a === b) {
      return true;
    }
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    for (const k of aKeys) {
      if (!bKeys.includes(k)) {
        return false;
      }
      const aProp = a[k];
      const bProp = b[k];
      if (isObject(aProp) && isObject(bProp)) {
        if (!deepEqual(aProp, bProp)) {
          return false;
        }
      } else if (aProp !== bProp) {
        return false;
      }
    }
    for (const k of bKeys) {
      if (!aKeys.includes(k)) {
        return false;
      }
    }
    return true;
  }
  function isObject(thing) {
    return thing !== null && typeof thing === "object";
  }
  var MAX_VALUE_MILLIS = 4 * 60 * 60 * 1e3;
  function getModularInstance(service) {
    if (service && service._delegate) {
      return service._delegate;
    } else {
      return service;
    }
  }

  // node_modules/@firebase/component/dist/esm/index.esm.js
  var Component = class {
    /**
     *
     * @param name The public service name, e.g. app, auth, firestore, database
     * @param instanceFactory Service factory responsible for creating the public interface
     * @param type whether the service provided by the component is public or private
     */
    constructor(name4, instanceFactory, type) {
      this.name = name4;
      this.instanceFactory = instanceFactory;
      this.type = type;
      this.multipleInstances = false;
      this.serviceProps = {};
      this.instantiationMode = "LAZY";
      this.onInstanceCreated = null;
    }
    setInstantiationMode(mode) {
      this.instantiationMode = mode;
      return this;
    }
    setMultipleInstances(multipleInstances) {
      this.multipleInstances = multipleInstances;
      return this;
    }
    setServiceProps(props) {
      this.serviceProps = props;
      return this;
    }
    setInstanceCreatedCallback(callback) {
      this.onInstanceCreated = callback;
      return this;
    }
  };
  var DEFAULT_ENTRY_NAME = "[DEFAULT]";
  var Provider = class {
    constructor(name4, container) {
      this.name = name4;
      this.container = container;
      this.component = null;
      this.instances = /* @__PURE__ */ new Map();
      this.instancesDeferred = /* @__PURE__ */ new Map();
      this.instancesOptions = /* @__PURE__ */ new Map();
      this.onInitCallbacks = /* @__PURE__ */ new Map();
    }
    /**
     * @param identifier A provider can provide multiple instances of a service
     * if this.component.multipleInstances is true.
     */
    get(identifier) {
      const normalizedIdentifier = this.normalizeInstanceIdentifier(identifier);
      if (!this.instancesDeferred.has(normalizedIdentifier)) {
        const deferred = new Deferred();
        this.instancesDeferred.set(normalizedIdentifier, deferred);
        if (this.isInitialized(normalizedIdentifier) || this.shouldAutoInitialize()) {
          try {
            const instance = this.getOrInitializeService({
              instanceIdentifier: normalizedIdentifier
            });
            if (instance) {
              deferred.resolve(instance);
            }
          } catch (e) {
          }
        }
      }
      return this.instancesDeferred.get(normalizedIdentifier).promise;
    }
    getImmediate(options) {
      const normalizedIdentifier = this.normalizeInstanceIdentifier(options?.identifier);
      const optional = options?.optional ?? false;
      if (this.isInitialized(normalizedIdentifier) || this.shouldAutoInitialize()) {
        try {
          return this.getOrInitializeService({
            instanceIdentifier: normalizedIdentifier
          });
        } catch (e) {
          if (optional) {
            return null;
          } else {
            throw e;
          }
        }
      } else {
        if (optional) {
          return null;
        } else {
          throw Error(`Service ${this.name} is not available`);
        }
      }
    }
    getComponent() {
      return this.component;
    }
    setComponent(component) {
      if (component.name !== this.name) {
        throw Error(`Mismatching Component ${component.name} for Provider ${this.name}.`);
      }
      if (this.component) {
        throw Error(`Component for ${this.name} has already been provided`);
      }
      this.component = component;
      if (!this.shouldAutoInitialize()) {
        return;
      }
      if (isComponentEager(component)) {
        try {
          this.getOrInitializeService({ instanceIdentifier: DEFAULT_ENTRY_NAME });
        } catch (e) {
        }
      }
      for (const [instanceIdentifier, instanceDeferred] of this.instancesDeferred.entries()) {
        const normalizedIdentifier = this.normalizeInstanceIdentifier(instanceIdentifier);
        try {
          const instance = this.getOrInitializeService({
            instanceIdentifier: normalizedIdentifier
          });
          instanceDeferred.resolve(instance);
        } catch (e) {
        }
      }
    }
    clearInstance(identifier = DEFAULT_ENTRY_NAME) {
      this.instancesDeferred.delete(identifier);
      this.instancesOptions.delete(identifier);
      this.instances.delete(identifier);
    }
    // app.delete() will call this method on every provider to delete the services
    // TODO: should we mark the provider as deleted?
    async delete() {
      const services = Array.from(this.instances.values());
      await Promise.all([
        ...services.filter((service) => "INTERNAL" in service).map((service) => service.INTERNAL.delete()),
        ...services.filter((service) => "_delete" in service).map((service) => service._delete())
      ]);
    }
    isComponentSet() {
      return this.component != null;
    }
    isInitialized(identifier = DEFAULT_ENTRY_NAME) {
      return this.instances.has(identifier);
    }
    getOptions(identifier = DEFAULT_ENTRY_NAME) {
      return this.instancesOptions.get(identifier) || {};
    }
    initialize(opts = {}) {
      const { options = {} } = opts;
      const normalizedIdentifier = this.normalizeInstanceIdentifier(opts.instanceIdentifier);
      if (this.isInitialized(normalizedIdentifier)) {
        throw Error(`${this.name}(${normalizedIdentifier}) has already been initialized`);
      }
      if (!this.isComponentSet()) {
        throw Error(`Component ${this.name} has not been registered yet`);
      }
      const instance = this.getOrInitializeService({
        instanceIdentifier: normalizedIdentifier,
        options
      });
      for (const [instanceIdentifier, instanceDeferred] of this.instancesDeferred.entries()) {
        const normalizedDeferredIdentifier = this.normalizeInstanceIdentifier(instanceIdentifier);
        if (normalizedIdentifier === normalizedDeferredIdentifier) {
          instanceDeferred.resolve(instance);
        }
      }
      return instance;
    }
    /**
     *
     * @param callback - a function that will be invoked  after the provider has been initialized by calling provider.initialize().
     * The function is invoked SYNCHRONOUSLY, so it should not execute any longrunning tasks in order to not block the program.
     *
     * @param identifier An optional instance identifier
     * @returns a function to unregister the callback
     */
    onInit(callback, identifier) {
      const normalizedIdentifier = this.normalizeInstanceIdentifier(identifier);
      const existingCallbacks = this.onInitCallbacks.get(normalizedIdentifier) ?? /* @__PURE__ */ new Set();
      existingCallbacks.add(callback);
      this.onInitCallbacks.set(normalizedIdentifier, existingCallbacks);
      const existingInstance = this.instances.get(normalizedIdentifier);
      if (existingInstance) {
        callback(existingInstance, normalizedIdentifier);
      }
      return () => {
        existingCallbacks.delete(callback);
      };
    }
    /**
     * Invoke onInit callbacks synchronously
     * @param instance the service instance`
     */
    invokeOnInitCallbacks(instance, identifier) {
      const callbacks = this.onInitCallbacks.get(identifier);
      if (!callbacks) {
        return;
      }
      for (const callback of callbacks) {
        try {
          callback(instance, identifier);
        } catch {
        }
      }
    }
    getOrInitializeService({ instanceIdentifier, options = {} }) {
      let instance = this.instances.get(instanceIdentifier);
      if (!instance && this.component) {
        instance = this.component.instanceFactory(this.container, {
          instanceIdentifier: normalizeIdentifierForFactory(instanceIdentifier),
          options
        });
        this.instances.set(instanceIdentifier, instance);
        this.instancesOptions.set(instanceIdentifier, options);
        this.invokeOnInitCallbacks(instance, instanceIdentifier);
        if (this.component.onInstanceCreated) {
          try {
            this.component.onInstanceCreated(this.container, instanceIdentifier, instance);
          } catch {
          }
        }
      }
      return instance || null;
    }
    normalizeInstanceIdentifier(identifier = DEFAULT_ENTRY_NAME) {
      if (this.component) {
        return this.component.multipleInstances ? identifier : DEFAULT_ENTRY_NAME;
      } else {
        return identifier;
      }
    }
    shouldAutoInitialize() {
      return !!this.component && this.component.instantiationMode !== "EXPLICIT";
    }
  };
  function normalizeIdentifierForFactory(identifier) {
    return identifier === DEFAULT_ENTRY_NAME ? void 0 : identifier;
  }
  function isComponentEager(component) {
    return component.instantiationMode === "EAGER";
  }
  var ComponentContainer = class {
    constructor(name4) {
      this.name = name4;
      this.providers = /* @__PURE__ */ new Map();
    }
    /**
     *
     * @param component Component being added
     * @param overwrite When a component with the same name has already been registered,
     * if overwrite is true: overwrite the existing component with the new component and create a new
     * provider with the new component. It can be useful in tests where you want to use different mocks
     * for different tests.
     * if overwrite is false: throw an exception
     */
    addComponent(component) {
      const provider = this.getProvider(component.name);
      if (provider.isComponentSet()) {
        throw new Error(`Component ${component.name} has already been registered with ${this.name}`);
      }
      provider.setComponent(component);
    }
    addOrOverwriteComponent(component) {
      const provider = this.getProvider(component.name);
      if (provider.isComponentSet()) {
        this.providers.delete(component.name);
      }
      this.addComponent(component);
    }
    /**
     * getProvider provides a type safe interface where it can only be called with a field name
     * present in NameServiceMapping interface.
     *
     * Firebase SDKs providing services should extend NameServiceMapping interface to register
     * themselves.
     */
    getProvider(name4) {
      if (this.providers.has(name4)) {
        return this.providers.get(name4);
      }
      const provider = new Provider(name4, this);
      this.providers.set(name4, provider);
      return provider;
    }
    getProviders() {
      return Array.from(this.providers.values());
    }
  };

  // node_modules/@firebase/logger/dist/esm/index.esm.js
  var instances = [];
  var LogLevel;
  (function(LogLevel2) {
    LogLevel2[LogLevel2["DEBUG"] = 0] = "DEBUG";
    LogLevel2[LogLevel2["VERBOSE"] = 1] = "VERBOSE";
    LogLevel2[LogLevel2["INFO"] = 2] = "INFO";
    LogLevel2[LogLevel2["WARN"] = 3] = "WARN";
    LogLevel2[LogLevel2["ERROR"] = 4] = "ERROR";
    LogLevel2[LogLevel2["SILENT"] = 5] = "SILENT";
  })(LogLevel || (LogLevel = {}));
  var levelStringToEnum = {
    "debug": LogLevel.DEBUG,
    "verbose": LogLevel.VERBOSE,
    "info": LogLevel.INFO,
    "warn": LogLevel.WARN,
    "error": LogLevel.ERROR,
    "silent": LogLevel.SILENT
  };
  var defaultLogLevel = LogLevel.INFO;
  var ConsoleMethod = {
    [LogLevel.DEBUG]: "log",
    [LogLevel.VERBOSE]: "log",
    [LogLevel.INFO]: "info",
    [LogLevel.WARN]: "warn",
    [LogLevel.ERROR]: "error"
  };
  var defaultLogHandler = (instance, logType, ...args) => {
    if (logType < instance.logLevel) {
      return;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const method = ConsoleMethod[logType];
    if (method) {
      console[method](`[${now}]  ${instance.name}:`, ...args);
    } else {
      throw new Error(`Attempted to log a message with an invalid logType (value: ${logType})`);
    }
  };
  var Logger = class {
    /**
     * Gives you an instance of a Logger to capture messages according to
     * Firebase's logging scheme.
     *
     * @param name The name that the logs will be associated with
     */
    constructor(name4) {
      this.name = name4;
      this._logLevel = defaultLogLevel;
      this._logHandler = defaultLogHandler;
      this._userLogHandler = null;
      instances.push(this);
    }
    get logLevel() {
      return this._logLevel;
    }
    set logLevel(val) {
      if (!(val in LogLevel)) {
        throw new TypeError(`Invalid value "${val}" assigned to \`logLevel\``);
      }
      this._logLevel = val;
    }
    // Workaround for setter/getter having to be the same type.
    setLogLevel(val) {
      this._logLevel = typeof val === "string" ? levelStringToEnum[val] : val;
    }
    get logHandler() {
      return this._logHandler;
    }
    set logHandler(val) {
      if (typeof val !== "function") {
        throw new TypeError("Value assigned to `logHandler` must be a function");
      }
      this._logHandler = val;
    }
    get userLogHandler() {
      return this._userLogHandler;
    }
    set userLogHandler(val) {
      this._userLogHandler = val;
    }
    /**
     * The functions below are all based on the `console` interface
     */
    debug(...args) {
      this._userLogHandler && this._userLogHandler(this, LogLevel.DEBUG, ...args);
      this._logHandler(this, LogLevel.DEBUG, ...args);
    }
    log(...args) {
      this._userLogHandler && this._userLogHandler(this, LogLevel.VERBOSE, ...args);
      this._logHandler(this, LogLevel.VERBOSE, ...args);
    }
    info(...args) {
      this._userLogHandler && this._userLogHandler(this, LogLevel.INFO, ...args);
      this._logHandler(this, LogLevel.INFO, ...args);
    }
    warn(...args) {
      this._userLogHandler && this._userLogHandler(this, LogLevel.WARN, ...args);
      this._logHandler(this, LogLevel.WARN, ...args);
    }
    error(...args) {
      this._userLogHandler && this._userLogHandler(this, LogLevel.ERROR, ...args);
      this._logHandler(this, LogLevel.ERROR, ...args);
    }
  };

  // node_modules/idb/build/wrap-idb-value.js
  var instanceOfAny = (object, constructors) => constructors.some((c) => object instanceof c);
  var idbProxyableTypes;
  var cursorAdvanceMethods;
  function getIdbProxyableTypes() {
    return idbProxyableTypes || (idbProxyableTypes = [
      IDBDatabase,
      IDBObjectStore,
      IDBIndex,
      IDBCursor,
      IDBTransaction
    ]);
  }
  function getCursorAdvanceMethods() {
    return cursorAdvanceMethods || (cursorAdvanceMethods = [
      IDBCursor.prototype.advance,
      IDBCursor.prototype.continue,
      IDBCursor.prototype.continuePrimaryKey
    ]);
  }
  var cursorRequestMap = /* @__PURE__ */ new WeakMap();
  var transactionDoneMap = /* @__PURE__ */ new WeakMap();
  var transactionStoreNamesMap = /* @__PURE__ */ new WeakMap();
  var transformCache = /* @__PURE__ */ new WeakMap();
  var reverseTransformCache = /* @__PURE__ */ new WeakMap();
  function promisifyRequest(request) {
    const promise = new Promise((resolve, reject) => {
      const unlisten = () => {
        request.removeEventListener("success", success);
        request.removeEventListener("error", error);
      };
      const success = () => {
        resolve(wrap(request.result));
        unlisten();
      };
      const error = () => {
        reject(request.error);
        unlisten();
      };
      request.addEventListener("success", success);
      request.addEventListener("error", error);
    });
    promise.then((value) => {
      if (value instanceof IDBCursor) {
        cursorRequestMap.set(value, request);
      }
    }).catch(() => {
    });
    reverseTransformCache.set(promise, request);
    return promise;
  }
  function cacheDonePromiseForTransaction(tx) {
    if (transactionDoneMap.has(tx))
      return;
    const done = new Promise((resolve, reject) => {
      const unlisten = () => {
        tx.removeEventListener("complete", complete);
        tx.removeEventListener("error", error);
        tx.removeEventListener("abort", error);
      };
      const complete = () => {
        resolve();
        unlisten();
      };
      const error = () => {
        reject(tx.error || new DOMException("AbortError", "AbortError"));
        unlisten();
      };
      tx.addEventListener("complete", complete);
      tx.addEventListener("error", error);
      tx.addEventListener("abort", error);
    });
    transactionDoneMap.set(tx, done);
  }
  var idbProxyTraps = {
    get(target, prop, receiver) {
      if (target instanceof IDBTransaction) {
        if (prop === "done")
          return transactionDoneMap.get(target);
        if (prop === "objectStoreNames") {
          return target.objectStoreNames || transactionStoreNamesMap.get(target);
        }
        if (prop === "store") {
          return receiver.objectStoreNames[1] ? void 0 : receiver.objectStore(receiver.objectStoreNames[0]);
        }
      }
      return wrap(target[prop]);
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
    has(target, prop) {
      if (target instanceof IDBTransaction && (prop === "done" || prop === "store")) {
        return true;
      }
      return prop in target;
    }
  };
  function replaceTraps(callback) {
    idbProxyTraps = callback(idbProxyTraps);
  }
  function wrapFunction(func) {
    if (func === IDBDatabase.prototype.transaction && !("objectStoreNames" in IDBTransaction.prototype)) {
      return function(storeNames, ...args) {
        const tx = func.call(unwrap(this), storeNames, ...args);
        transactionStoreNamesMap.set(tx, storeNames.sort ? storeNames.sort() : [storeNames]);
        return wrap(tx);
      };
    }
    if (getCursorAdvanceMethods().includes(func)) {
      return function(...args) {
        func.apply(unwrap(this), args);
        return wrap(cursorRequestMap.get(this));
      };
    }
    return function(...args) {
      return wrap(func.apply(unwrap(this), args));
    };
  }
  function transformCachableValue(value) {
    if (typeof value === "function")
      return wrapFunction(value);
    if (value instanceof IDBTransaction)
      cacheDonePromiseForTransaction(value);
    if (instanceOfAny(value, getIdbProxyableTypes()))
      return new Proxy(value, idbProxyTraps);
    return value;
  }
  function wrap(value) {
    if (value instanceof IDBRequest)
      return promisifyRequest(value);
    if (transformCache.has(value))
      return transformCache.get(value);
    const newValue = transformCachableValue(value);
    if (newValue !== value) {
      transformCache.set(value, newValue);
      reverseTransformCache.set(newValue, value);
    }
    return newValue;
  }
  var unwrap = (value) => reverseTransformCache.get(value);

  // node_modules/idb/build/index.js
  function openDB(name4, version3, { blocked, upgrade, blocking, terminated } = {}) {
    const request = indexedDB.open(name4, version3);
    const openPromise = wrap(request);
    if (upgrade) {
      request.addEventListener("upgradeneeded", (event) => {
        upgrade(wrap(request.result), event.oldVersion, event.newVersion, wrap(request.transaction), event);
      });
    }
    if (blocked) {
      request.addEventListener("blocked", (event) => blocked(
        // Casting due to https://github.com/microsoft/TypeScript-DOM-lib-generator/pull/1405
        event.oldVersion,
        event.newVersion,
        event
      ));
    }
    openPromise.then((db) => {
      if (terminated)
        db.addEventListener("close", () => terminated());
      if (blocking) {
        db.addEventListener("versionchange", (event) => blocking(event.oldVersion, event.newVersion, event));
      }
    }).catch(() => {
    });
    return openPromise;
  }
  var readMethods = ["get", "getKey", "getAll", "getAllKeys", "count"];
  var writeMethods = ["put", "add", "delete", "clear"];
  var cachedMethods = /* @__PURE__ */ new Map();
  function getMethod(target, prop) {
    if (!(target instanceof IDBDatabase && !(prop in target) && typeof prop === "string")) {
      return;
    }
    if (cachedMethods.get(prop))
      return cachedMethods.get(prop);
    const targetFuncName = prop.replace(/FromIndex$/, "");
    const useIndex = prop !== targetFuncName;
    const isWrite = writeMethods.includes(targetFuncName);
    if (
      // Bail if the target doesn't exist on the target. Eg, getAll isn't in Edge.
      !(targetFuncName in (useIndex ? IDBIndex : IDBObjectStore).prototype) || !(isWrite || readMethods.includes(targetFuncName))
    ) {
      return;
    }
    const method = async function(storeName, ...args) {
      const tx = this.transaction(storeName, isWrite ? "readwrite" : "readonly");
      let target2 = tx.store;
      if (useIndex)
        target2 = target2.index(args.shift());
      return (await Promise.all([
        target2[targetFuncName](...args),
        isWrite && tx.done
      ]))[0];
    };
    cachedMethods.set(prop, method);
    return method;
  }
  replaceTraps((oldTraps) => ({
    ...oldTraps,
    get: (target, prop, receiver) => getMethod(target, prop) || oldTraps.get(target, prop, receiver),
    has: (target, prop) => !!getMethod(target, prop) || oldTraps.has(target, prop)
  }));

  // node_modules/@firebase/app/dist/esm/index.esm.js
  var PlatformLoggerServiceImpl = class {
    constructor(container) {
      this.container = container;
    }
    // In initial implementation, this will be called by installations on
    // auth token refresh, and installations will send this string.
    getPlatformInfoString() {
      const providers = this.container.getProviders();
      return providers.map((provider) => {
        if (isVersionServiceProvider(provider)) {
          const service = provider.getImmediate();
          return `${service.library}/${service.version}`;
        } else {
          return null;
        }
      }).filter((logString) => logString).join(" ");
    }
  };
  function isVersionServiceProvider(provider) {
    const component = provider.getComponent();
    return component?.type === "VERSION";
  }
  var name$r = "@firebase/app";
  var version$1 = "0.16.7";
  var logger = new Logger("@firebase/app");
  var name$q = "@firebase/app-compat";
  var name$p = "@firebase/analytics-compat";
  var name$o = "@firebase/analytics";
  var name$n = "@firebase/app-check-compat";
  var name$m = "@firebase/app-check";
  var name$l = "@firebase/auth";
  var name$k = "@firebase/auth-compat";
  var name$j = "@firebase/crashlytics";
  var name$i = "@firebase/database";
  var name$h = "@firebase/data-connect";
  var name$g = "@firebase/database-compat";
  var name$f = "@firebase/functions";
  var name$e = "@firebase/functions-compat";
  var name$d = "@firebase/installations";
  var name$c = "@firebase/installations-compat";
  var name$b = "@firebase/messaging";
  var name$a = "@firebase/messaging-compat";
  var name$9 = "@firebase/performance";
  var name$8 = "@firebase/performance-compat";
  var name$7 = "@firebase/remote-config";
  var name$6 = "@firebase/remote-config-compat";
  var name$5 = "@firebase/storage";
  var name$4 = "@firebase/storage-compat";
  var name$3 = "@firebase/firestore";
  var name$2 = "@firebase/ai";
  var name$1 = "@firebase/firestore-compat";
  var name = "firebase";
  var DEFAULT_ENTRY_NAME2 = "[DEFAULT]";
  var PLATFORM_LOG_STRING = {
    [name$r]: "fire-core",
    [name$q]: "fire-core-compat",
    [name$o]: "fire-analytics",
    [name$p]: "fire-analytics-compat",
    [name$m]: "fire-app-check",
    [name$n]: "fire-app-check-compat",
    [name$l]: "fire-auth",
    [name$k]: "fire-auth-compat",
    [name$j]: "fire-cls",
    [name$i]: "fire-rtdb",
    [name$h]: "fire-data-connect",
    [name$g]: "fire-rtdb-compat",
    [name$f]: "fire-fn",
    [name$e]: "fire-fn-compat",
    [name$d]: "fire-iid",
    [name$c]: "fire-iid-compat",
    [name$b]: "fire-fcm",
    [name$a]: "fire-fcm-compat",
    [name$9]: "fire-perf",
    [name$8]: "fire-perf-compat",
    [name$7]: "fire-rc",
    [name$6]: "fire-rc-compat",
    [name$5]: "fire-gcs",
    [name$4]: "fire-gcs-compat",
    [name$3]: "fire-fst",
    [name$1]: "fire-fst-compat",
    [name$2]: "fire-vertex",
    "fire-js": "fire-js",
    // Platform identifier for JS SDK.
    [name]: "fire-js-all"
  };
  var _apps = /* @__PURE__ */ new Map();
  var _serverApps = /* @__PURE__ */ new Map();
  var _components = /* @__PURE__ */ new Map();
  function _addComponent(app, component) {
    try {
      app.container.addComponent(component);
    } catch (e) {
      logger.debug(`Component ${component.name} failed to register with FirebaseApp ${app.name}`, e);
    }
  }
  function _registerComponent(component) {
    const componentName = component.name;
    if (_components.has(componentName)) {
      logger.debug(`There were multiple attempts to register component ${componentName}.`);
      return false;
    }
    _components.set(componentName, component);
    for (const app of _apps.values()) {
      _addComponent(app, component);
    }
    for (const serverApp of _serverApps.values()) {
      _addComponent(serverApp, component);
    }
    return true;
  }
  function _getProvider(app, name4) {
    const heartbeatController = app.container.getProvider("heartbeat").getImmediate({ optional: true });
    if (heartbeatController) {
      void heartbeatController.triggerHeartbeat();
    }
    return app.container.getProvider(name4);
  }
  function _isFirebaseServerApp(obj) {
    if (obj === null || obj === void 0) {
      return false;
    }
    return obj.settings !== void 0;
  }
  var ERRORS = {
    [
      "no-app"
      /* AppError.NO_APP */
    ]: "No Firebase App '{$appName}' has been created - call initializeApp() first",
    [
      "bad-app-name"
      /* AppError.BAD_APP_NAME */
    ]: "Illegal App name: '{$appName}'",
    [
      "duplicate-app"
      /* AppError.DUPLICATE_APP */
    ]: "Firebase App named '{$appName}' already exists with different {$mismatchedParam}. Existing: '{$oldValue}'. New: '{$newValue}'.",
    [
      "app-deleted"
      /* AppError.APP_DELETED */
    ]: "Firebase App named '{$appName}' already deleted",
    [
      "server-app-deleted"
      /* AppError.SERVER_APP_DELETED */
    ]: "Firebase Server App has been deleted",
    [
      "no-options"
      /* AppError.NO_OPTIONS */
    ]: "Need to provide options, when not being deployed to hosting via source.",
    [
      "invalid-app-argument"
      /* AppError.INVALID_APP_ARGUMENT */
    ]: "firebase.{$appName}() takes either no argument or a Firebase App instance.",
    [
      "invalid-log-argument"
      /* AppError.INVALID_LOG_ARGUMENT */
    ]: "First argument to `onLog` must be null or a function.",
    [
      "idb-open"
      /* AppError.IDB_OPEN */
    ]: "Error thrown when opening IndexedDB. Original error: {$originalErrorMessage}.",
    [
      "idb-get"
      /* AppError.IDB_GET */
    ]: "Error thrown when reading from IndexedDB. Original error: {$originalErrorMessage}.",
    [
      "idb-set"
      /* AppError.IDB_WRITE */
    ]: "Error thrown when writing to IndexedDB. Original error: {$originalErrorMessage}.",
    [
      "idb-delete"
      /* AppError.IDB_DELETE */
    ]: "Error thrown when deleting from IndexedDB. Original error: {$originalErrorMessage}.",
    [
      "finalization-registry-not-supported"
      /* AppError.FINALIZATION_REGISTRY_NOT_SUPPORTED */
    ]: "FirebaseServerApp deleteOnDeref field defined but the JS runtime does not support FinalizationRegistry.",
    [
      "invalid-server-app-environment"
      /* AppError.INVALID_SERVER_APP_ENVIRONMENT */
    ]: "FirebaseServerApp is not for use in browser environments."
  };
  var ERROR_FACTORY = new ErrorFactory("app", "Firebase", ERRORS);
  var FirebaseAppImpl = class {
    constructor(options, config, container) {
      this._isDeleted = false;
      this._options = { ...options };
      this._config = { ...config };
      this._name = config.name;
      this._automaticDataCollectionEnabled = config.automaticDataCollectionEnabled;
      this._container = container;
      this.container.addComponent(new Component(
        "app",
        () => this,
        "PUBLIC"
        /* ComponentType.PUBLIC */
      ));
    }
    get automaticDataCollectionEnabled() {
      this.checkDestroyed();
      return this._automaticDataCollectionEnabled;
    }
    set automaticDataCollectionEnabled(val) {
      this.checkDestroyed();
      this._automaticDataCollectionEnabled = val;
    }
    get name() {
      this.checkDestroyed();
      return this._name;
    }
    get options() {
      this.checkDestroyed();
      return this._options;
    }
    get config() {
      this.checkDestroyed();
      return this._config;
    }
    get container() {
      return this._container;
    }
    get isDeleted() {
      return this._isDeleted;
    }
    set isDeleted(val) {
      this._isDeleted = val;
    }
    /**
     * This function will throw an Error if the App has already been deleted -
     * use before performing API actions on the App.
     */
    checkDestroyed() {
      if (this.isDeleted) {
        throw ERROR_FACTORY.create("app-deleted", { appName: this._name });
      }
    }
  };
  function initializeApp(_options, rawConfig = {}) {
    let options = _options;
    if (typeof rawConfig !== "object") {
      const name5 = rawConfig;
      rawConfig = { name: name5 };
    }
    const config = {
      name: DEFAULT_ENTRY_NAME2,
      automaticDataCollectionEnabled: true,
      ...rawConfig
    };
    const name4 = config.name;
    if (typeof name4 !== "string" || !name4) {
      throw ERROR_FACTORY.create("bad-app-name", {
        appName: String(name4)
      });
    }
    options || (options = getDefaultAppConfig());
    if (!options) {
      throw ERROR_FACTORY.create(
        "no-options"
        /* AppError.NO_OPTIONS */
      );
    }
    const existingApp = _apps.get(name4);
    if (existingApp) {
      if (!deepEqual(options, existingApp.options)) {
        throw ERROR_FACTORY.create("duplicate-app", {
          appName: name4,
          mismatchedParam: "options",
          oldValue: JSON.stringify(existingApp.options),
          newValue: JSON.stringify(options)
        });
      } else if (!deepEqual(config, existingApp.config)) {
        throw ERROR_FACTORY.create("duplicate-app", {
          appName: name4,
          mismatchedParam: "config",
          oldValue: JSON.stringify(existingApp.config),
          newValue: JSON.stringify(config)
        });
      } else {
        return existingApp;
      }
    }
    const container = new ComponentContainer(name4);
    for (const component of _components.values()) {
      container.addComponent(component);
    }
    const newApp = new FirebaseAppImpl(options, config, container);
    _apps.set(name4, newApp);
    return newApp;
  }
  function getApp(name4 = DEFAULT_ENTRY_NAME2) {
    const app = _apps.get(name4);
    if (!app && name4 === DEFAULT_ENTRY_NAME2 && getDefaultAppConfig()) {
      return initializeApp();
    }
    if (!app) {
      throw ERROR_FACTORY.create("no-app", { appName: name4 });
    }
    return app;
  }
  function getApps() {
    return Array.from(_apps.values());
  }
  function registerVersion(libraryKeyOrName, version3, variant) {
    let library = PLATFORM_LOG_STRING[libraryKeyOrName] ?? libraryKeyOrName;
    if (variant) {
      library += `-${variant}`;
    }
    const libraryMismatch = library.match(/\s|\//);
    const versionMismatch = version3.match(/\s|\//);
    if (libraryMismatch || versionMismatch) {
      const warning = [
        `Unable to register library "${library}" with version "${version3}":`
      ];
      if (libraryMismatch) {
        warning.push(`library name "${library}" contains illegal characters (whitespace or "/")`);
      }
      if (libraryMismatch && versionMismatch) {
        warning.push("and");
      }
      if (versionMismatch) {
        warning.push(`version name "${version3}" contains illegal characters (whitespace or "/")`);
      }
      logger.warn(warning.join(" "));
      return;
    }
    _registerComponent(new Component(
      `${library}-version`,
      () => ({ library, version: version3 }),
      "VERSION"
      /* ComponentType.VERSION */
    ));
  }
  var DB_NAME = "firebase-heartbeat-database";
  var DB_VERSION = 1;
  var STORE_NAME = "firebase-heartbeat-store";
  var dbPromise = null;
  function getDbPromise() {
    if (!dbPromise) {
      dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade: (db, oldVersion) => {
          switch (oldVersion) {
            case 0:
              try {
                db.createObjectStore(STORE_NAME);
              } catch (e) {
                console.warn(e);
              }
          }
        }
      }).catch((e) => {
        throw ERROR_FACTORY.create("idb-open", {
          originalErrorMessage: e.message
        });
      });
    }
    return dbPromise;
  }
  async function readHeartbeatsFromIndexedDB(app) {
    try {
      const db = await getDbPromise();
      const tx = db.transaction(STORE_NAME);
      const result = await tx.objectStore(STORE_NAME).get(computeKey(app));
      await tx.done;
      return result;
    } catch (e) {
      if (e instanceof FirebaseError) {
        logger.warn(e.message);
      } else {
        const idbGetError = ERROR_FACTORY.create("idb-get", {
          originalErrorMessage: e?.message
        });
        logger.warn(idbGetError.message);
      }
    }
  }
  async function writeHeartbeatsToIndexedDB(app, heartbeatObject) {
    try {
      const db = await getDbPromise();
      const tx = db.transaction(STORE_NAME, "readwrite");
      const objectStore = tx.objectStore(STORE_NAME);
      await objectStore.put(heartbeatObject, computeKey(app));
      await tx.done;
    } catch (e) {
      if (e instanceof FirebaseError) {
        logger.warn(e.message);
      } else {
        const idbGetError = ERROR_FACTORY.create("idb-set", {
          originalErrorMessage: e?.message
        });
        logger.warn(idbGetError.message);
      }
    }
  }
  function computeKey(app) {
    return `${app.name}!${app.options.appId}`;
  }
  var MAX_HEADER_BYTES = 1024;
  var MAX_NUM_STORED_HEARTBEATS = 30;
  var HeartbeatServiceImpl = class {
    constructor(container) {
      this.container = container;
      this._heartbeatsCache = null;
      const app = this.container.getProvider("app").getImmediate();
      this._storage = new HeartbeatStorageImpl(app);
      this._heartbeatsCachePromise = this._storage.read().then((result) => {
        this._heartbeatsCache = result;
        return result;
      });
    }
    /**
     * Called to report a heartbeat. The function will generate
     * a HeartbeatsByUserAgent object, update heartbeatsCache, and persist it
     * to IndexedDB.
     * Note that we only store one heartbeat per day. So if a heartbeat for today is
     * already logged, subsequent calls to this function in the same day will be ignored.
     */
    async triggerHeartbeat() {
      try {
        const platformLogger = this.container.getProvider("platform-logger").getImmediate();
        const agent = platformLogger.getPlatformInfoString();
        const date = getUTCDateString();
        if (this._heartbeatsCache?.heartbeats == null) {
          this._heartbeatsCache = await this._heartbeatsCachePromise;
          if (this._heartbeatsCache?.heartbeats == null) {
            return;
          }
        }
        if (this._heartbeatsCache.lastSentHeartbeatDate === date || this._heartbeatsCache.heartbeats.some((singleDateHeartbeat) => singleDateHeartbeat.date === date)) {
          return;
        } else {
          this._heartbeatsCache.heartbeats.push({ date, agent });
          if (this._heartbeatsCache.heartbeats.length > MAX_NUM_STORED_HEARTBEATS) {
            const earliestHeartbeatIdx = getEarliestHeartbeatIdx(this._heartbeatsCache.heartbeats);
            this._heartbeatsCache.heartbeats.splice(earliestHeartbeatIdx, 1);
          }
        }
        return this._storage.overwrite(this._heartbeatsCache);
      } catch (e) {
        logger.warn(e);
      }
    }
    /**
     * Returns a base64 encoded string which can be attached to the heartbeat-specific header directly.
     * It also clears all heartbeats from memory as well as in IndexedDB.
     *
     * NOTE: Consuming product SDKs should not send the header if this method
     * returns an empty string.
     */
    async getHeartbeatsHeader() {
      try {
        if (this._heartbeatsCache === null) {
          await this._heartbeatsCachePromise;
        }
        if (this._heartbeatsCache?.heartbeats == null || this._heartbeatsCache.heartbeats.length === 0) {
          return "";
        }
        const date = getUTCDateString();
        const { heartbeatsToSend, unsentEntries } = extractHeartbeatsForHeader(this._heartbeatsCache.heartbeats);
        const headerString = base64urlEncodeWithoutPadding(JSON.stringify({ version: 2, heartbeats: heartbeatsToSend }));
        this._heartbeatsCache.lastSentHeartbeatDate = date;
        if (unsentEntries.length > 0) {
          this._heartbeatsCache.heartbeats = unsentEntries;
          await this._storage.overwrite(this._heartbeatsCache);
        } else {
          this._heartbeatsCache.heartbeats = [];
          void this._storage.overwrite(this._heartbeatsCache);
        }
        return headerString;
      } catch (e) {
        logger.warn(e);
        return "";
      }
    }
  };
  function getUTCDateString() {
    const today = /* @__PURE__ */ new Date();
    return today.toISOString().substring(0, 10);
  }
  function extractHeartbeatsForHeader(heartbeatsCache, maxSize = MAX_HEADER_BYTES) {
    const heartbeatsToSend = [];
    let unsentEntries = heartbeatsCache.slice();
    for (const singleDateHeartbeat of heartbeatsCache) {
      const heartbeatEntry = heartbeatsToSend.find((hb) => hb.agent === singleDateHeartbeat.agent);
      if (!heartbeatEntry) {
        heartbeatsToSend.push({
          agent: singleDateHeartbeat.agent,
          dates: [singleDateHeartbeat.date]
        });
        if (countBytes(heartbeatsToSend) > maxSize) {
          heartbeatsToSend.pop();
          break;
        }
      } else {
        heartbeatEntry.dates.push(singleDateHeartbeat.date);
        if (countBytes(heartbeatsToSend) > maxSize) {
          heartbeatEntry.dates.pop();
          break;
        }
      }
      unsentEntries = unsentEntries.slice(1);
    }
    return {
      heartbeatsToSend,
      unsentEntries
    };
  }
  var HeartbeatStorageImpl = class {
    constructor(app) {
      this.app = app;
      this._canUseIndexedDBPromise = this.runIndexedDBEnvironmentCheck();
    }
    async runIndexedDBEnvironmentCheck() {
      if (!isIndexedDBAvailable()) {
        return false;
      } else {
        return validateIndexedDBOpenable().then(() => true).catch(() => false);
      }
    }
    /**
     * Read all heartbeats.
     */
    async read() {
      const canUseIndexedDB = await this._canUseIndexedDBPromise;
      if (!canUseIndexedDB) {
        return { heartbeats: [] };
      } else {
        const idbHeartbeatObject = await readHeartbeatsFromIndexedDB(this.app);
        if (idbHeartbeatObject?.heartbeats) {
          return idbHeartbeatObject;
        } else {
          return { heartbeats: [] };
        }
      }
    }
    // overwrite the storage with the provided heartbeats
    async overwrite(heartbeatsObject) {
      const canUseIndexedDB = await this._canUseIndexedDBPromise;
      if (!canUseIndexedDB) {
        return;
      } else {
        const existingHeartbeatsObject = await this.read();
        return writeHeartbeatsToIndexedDB(this.app, {
          lastSentHeartbeatDate: heartbeatsObject.lastSentHeartbeatDate ?? existingHeartbeatsObject.lastSentHeartbeatDate,
          heartbeats: heartbeatsObject.heartbeats
        });
      }
    }
    // add heartbeats
    async add(heartbeatsObject) {
      const canUseIndexedDB = await this._canUseIndexedDBPromise;
      if (!canUseIndexedDB) {
        return;
      } else {
        const existingHeartbeatsObject = await this.read();
        return writeHeartbeatsToIndexedDB(this.app, {
          lastSentHeartbeatDate: heartbeatsObject.lastSentHeartbeatDate ?? existingHeartbeatsObject.lastSentHeartbeatDate,
          heartbeats: [
            ...existingHeartbeatsObject.heartbeats,
            ...heartbeatsObject.heartbeats
          ]
        });
      }
    }
  };
  function countBytes(heartbeatsCache) {
    return base64urlEncodeWithoutPadding(
      // heartbeatsCache wrapper properties
      JSON.stringify({ version: 2, heartbeats: heartbeatsCache })
    ).length;
  }
  function getEarliestHeartbeatIdx(heartbeats) {
    if (heartbeats.length === 0) {
      return -1;
    }
    let earliestHeartbeatIdx = 0;
    let earliestHeartbeatDate = heartbeats[0].date;
    for (let i = 1; i < heartbeats.length; i++) {
      if (heartbeats[i].date < earliestHeartbeatDate) {
        earliestHeartbeatDate = heartbeats[i].date;
        earliestHeartbeatIdx = i;
      }
    }
    return earliestHeartbeatIdx;
  }
  function registerCoreComponents(variant) {
    _registerComponent(new Component(
      "platform-logger",
      (container) => new PlatformLoggerServiceImpl(container),
      "PRIVATE"
      /* ComponentType.PRIVATE */
    ));
    _registerComponent(new Component(
      "heartbeat",
      (container) => new HeartbeatServiceImpl(container),
      "PRIVATE"
      /* ComponentType.PRIVATE */
    ));
    registerVersion(name$r, version$1, variant);
    registerVersion(name$r, version$1, "esm2020");
    registerVersion("fire-js", "");
  }
  registerCoreComponents("");

  // node_modules/firebase/app/dist/esm/index.esm.js
  var name2 = "firebase";
  var version = "13.4.0";
  registerVersion(name2, version, "app");

  // node_modules/@firebase/ai/dist/esm/index.esm.js
  var name3 = "@firebase/ai";
  var version2 = "3.1.0";
  var AI_TYPE = "AI";
  var DEFAULT_LOCATION = "global";
  var DEFAULT_DOMAIN = "firebasevertexai.googleapis.com";
  var DEFAULT_API_VERSION = "v1beta";
  var PACKAGE_VERSION = version2;
  var LANGUAGE_TAG = "gl-js";
  var HYBRID_TAG = "hybrid";
  var DEFAULT_FETCH_TIMEOUT_MS = 180 * 1e3;
  var DEFAULT_HYBRID_IN_CLOUD_MODEL = "gemini-3.5-flash-lite";
  var AIError = class _AIError extends FirebaseError {
    /**
     * Constructs a new instance of the `AIError` class.
     *
     * @param code - The error code from {@link (AIErrorCode:type)}.
     * @param message - A human-readable message describing the error.
     * @param customErrorData - Optional error data.
     */
    constructor(code, message, customErrorData) {
      const service = AI_TYPE;
      const fullCode = `${service}/${code}`;
      const fullMessage = `${service}: ${message} (${fullCode})`;
      super(code, fullMessage);
      this.code = code;
      this.customErrorData = customErrorData;
      if (Error.captureStackTrace) {
        Error.captureStackTrace(this, _AIError);
      }
      Object.setPrototypeOf(this, _AIError.prototype);
      this.toString = () => fullMessage;
    }
  };
  var POSSIBLE_ROLES = ["user", "model", "function", "system"];
  var HarmSeverity = {
    /**
     * Negligible level of harm severity.
     */
    HARM_SEVERITY_NEGLIGIBLE: "HARM_SEVERITY_NEGLIGIBLE",
    /**
     * Low level of harm severity.
     */
    HARM_SEVERITY_LOW: "HARM_SEVERITY_LOW",
    /**
     * Medium level of harm severity.
     */
    HARM_SEVERITY_MEDIUM: "HARM_SEVERITY_MEDIUM",
    /**
     * High level of harm severity.
     */
    HARM_SEVERITY_HIGH: "HARM_SEVERITY_HIGH",
    /**
     * Harm severity is not supported.
     *
     * @remarks
     * The GoogleAI backend does not support `HarmSeverity`, so this value is used as a fallback.
     */
    HARM_SEVERITY_UNSUPPORTED: "HARM_SEVERITY_UNSUPPORTED"
  };
  var FinishReason = {
    /**
     * Natural stop point of the model or provided stop sequence.
     */
    STOP: "STOP",
    /**
     * The maximum number of tokens as specified in the request was reached.
     */
    MAX_TOKENS: "MAX_TOKENS",
    /**
     * The candidate content was flagged for safety reasons.
     */
    SAFETY: "SAFETY",
    /**
     * The candidate content was flagged for recitation reasons.
     */
    RECITATION: "RECITATION",
    /**
     * Unknown reason.
     */
    OTHER: "OTHER",
    /**
     * The candidate content contained forbidden terms.
     */
    BLOCKLIST: "BLOCKLIST",
    /**
     * The candidate content potentially contained prohibited content.
     */
    PROHIBITED_CONTENT: "PROHIBITED_CONTENT",
    /**
     * The candidate content potentially contained Sensitive Personally Identifiable Information (SPII).
     */
    SPII: "SPII",
    /**
     * The function call generated by the model was invalid.
     */
    MALFORMED_FUNCTION_CALL: "MALFORMED_FUNCTION_CALL",
    /**
     * Token generation stopped because generated images contain safety violations.
     */
    IMAGE_SAFETY: "IMAGE_SAFETY",
    /**
     * Image generation stopped because generated images have other prohibited content.
     */
    IMAGE_PROHIBITED_CONTENT: "IMAGE_PROHIBITED_CONTENT",
    /**
     * Image generation stopped because of other miscellaneous issue.
     */
    IMAGE_OTHER: "IMAGE_OTHER",
    /**
     * The model was expected to generate an image, but none was generated.
     */
    NO_IMAGE: "NO_IMAGE",
    /**
     * Image generation stopped due to recitation.
     */
    IMAGE_RECITATION: "IMAGE_RECITATION",
    /**
     * The response candidate content was flagged for using an unsupported language.
     */
    LANGUAGE: "LANGUAGE",
    /**
     * Model generated a tool call but no tools were enabled in the request.
     */
    UNEXPECTED_TOOL_CALL: "UNEXPECTED_TOOL_CALL",
    /**
     * Model called too many tools consecutively, thus the system exited execution.
     */
    TOO_MANY_TOOL_CALLS: "TOO_MANY_TOOL_CALLS",
    /**
     * Request has at least one thought signature missing.
     */
    MISSING_THOUGHT_SIGNATURE: "MISSING_THOUGHT_SIGNATURE",
    /**
     * Finished due to malformed response.
     */
    MALFORMED_RESPONSE: "MALFORMED_RESPONSE"
  };
  var InferenceMode = {
    "PREFER_ON_DEVICE": "prefer_on_device",
    "ONLY_ON_DEVICE": "only_on_device",
    "ONLY_IN_CLOUD": "only_in_cloud",
    "PREFER_IN_CLOUD": "prefer_in_cloud"
  };
  var InferenceSource = {
    "ON_DEVICE": "on_device",
    "IN_CLOUD": "in_cloud"
  };
  var AIErrorCode = {
    /** A generic error occurred. */
    ERROR: "error",
    /** An error occurred in a request. */
    REQUEST_ERROR: "request-error",
    /** An error occurred in a response. */
    RESPONSE_ERROR: "response-error",
    /** An error occurred while performing a fetch. */
    FETCH_ERROR: "fetch-error",
    /** An error occurred because an operation was attempted on a closed session. */
    SESSION_CLOSED: "session-closed",
    /** An error associated with a Content object.  */
    INVALID_CONTENT: "invalid-content",
    /** An error due to the Firebase API not being enabled in the Console. */
    API_NOT_ENABLED: "api-not-enabled",
    /**
     * An error occurred because {@link getAI | getAI()} was called with options that conflict with
     * those of an existing {@link AI} instance for the same app and backend.
     */
    ALREADY_INITIALIZED: "already-initialized",
    /** An error due to invalid Schema input.  */
    INVALID_SCHEMA: "invalid-schema",
    /** An error occurred due to a missing Firebase API key. */
    NO_API_KEY: "no-api-key",
    /** An error occurred due to a missing Firebase app ID. */
    NO_APP_ID: "no-app-id",
    /** An error occurred due to a model name not being specified during initialization. */
    NO_MODEL: "no-model",
    /** An error occurred due to a missing project ID. */
    NO_PROJECT_ID: "no-project-id",
    /** An error occurred while parsing. */
    PARSE_FAILED: "parse-failed",
    /** An error occurred due an attempt to use an unsupported feature. */
    UNSUPPORTED: "unsupported"
  };
  var BackendType = {
    /**
     * Identifies the backend service for the Agent Platform Gemini API provided through Google Cloud.
     * Use this constant when creating a {@link AgentPlatformBackend} configuration.
     */
    AGENT_PLATFORM: "AGENT_PLATFORM",
    /**
     * Identifies the backend service for the Gemini Developer API ({@link https://ai.google/ | Google AI}).
     * Use this constant when creating a {@link GoogleAIBackend} configuration.
     */
    GOOGLE_AI: "GOOGLE_AI"
  };
  var Backend = class {
    /**
     * Protected constructor for use by subclasses.
     * @param type - The backend type.
     */
    constructor(type) {
      this.backendType = type;
    }
  };
  var GoogleAIBackend = class extends Backend {
    /**
     * Creates a configuration object for the Gemini Developer API backend.
     */
    constructor() {
      super(BackendType.GOOGLE_AI);
    }
    /**
     * @internal
     */
    _getModelPath(project, model) {
      return `/${DEFAULT_API_VERSION}/projects/${project}/${model}`;
    }
    /**
     * @internal
     */
    _getTemplatePath(project, templateId) {
      return `/${DEFAULT_API_VERSION}/projects/${project}/templates/${templateId}`;
    }
  };
  var AgentPlatformBackend = class extends Backend {
    /**
     * Creates a configuration object for the Agent Platform backend.
     *
     * @param location - The region identifier, defaulting to `global`;
     * see {@link https://firebase.google.com/docs/ai-logic/locations?api=vertex#available-locations | Agent Platform locations}
     * for a list of supported locations.
     */
    constructor(location) {
      super(BackendType.AGENT_PLATFORM);
      this.location = DEFAULT_LOCATION;
      if (location) {
        this.location = location;
      }
    }
    /**
     * @internal
     */
    _getModelPath(project, model) {
      return `/${DEFAULT_API_VERSION}/projects/${project}/locations/${this.location}/${model}`;
    }
    /**
     * @internal
     */
    _getTemplatePath(project, templateId) {
      return `/${DEFAULT_API_VERSION}/projects/${project}/locations/${this.location}/templates/${templateId}`;
    }
  };
  function encodeInstanceIdentifier(backend) {
    if (backend instanceof GoogleAIBackend) {
      return `${AI_TYPE}/googleai`;
    } else if (backend instanceof AgentPlatformBackend) {
      return `${AI_TYPE}/agentplatform/${backend.location}`;
    } else {
      throw new AIError(AIErrorCode.ERROR, `Invalid backend: ${JSON.stringify(backend.backendType)}`);
    }
  }
  function decodeInstanceIdentifier(instanceIdentifier) {
    const identifierParts = instanceIdentifier.split("/");
    if (identifierParts[0] !== AI_TYPE) {
      throw new AIError(AIErrorCode.ERROR, `Invalid instance identifier, unknown prefix '${identifierParts[0]}'`);
    }
    const backendType = identifierParts[1];
    switch (backendType) {
      case "agentplatform":
        const location = identifierParts[2];
        if (!location) {
          throw new AIError(AIErrorCode.ERROR, `Invalid instance identifier, unknown location '${instanceIdentifier}'`);
        }
        return new AgentPlatformBackend(location);
      case "googleai":
        return new GoogleAIBackend();
      default:
        throw new AIError(AIErrorCode.ERROR, `Invalid instance identifier string: '${instanceIdentifier}'`);
    }
  }
  var logger2 = new Logger("@firebase/ai");
  var Availability;
  (function(Availability2) {
    Availability2["UNAVAILABLE"] = "unavailable";
    Availability2["DOWNLOADABLE"] = "downloadable";
    Availability2["DOWNLOADING"] = "downloading";
    Availability2["AVAILABLE"] = "available";
  })(Availability || (Availability = {}));
  var defaultExpectedText = {
    type: "text",
    languages: ["en"]
  };
  var defaultExpectedInputs = [
    defaultExpectedText,
    { type: "image" }
  ];
  var defaultExpectedOutputs = [
    defaultExpectedText
  ];
  var ChromeAdapterImpl = class _ChromeAdapterImpl {
    constructor(languageModelProvider, mode, onDeviceParams) {
      this.languageModelProvider = languageModelProvider;
      this.mode = mode;
      this.downloadPromise = null;
      this.onDeviceParams = {
        createOptions: {
          expectedInputs: defaultExpectedInputs,
          expectedOutputs: defaultExpectedOutputs
        }
      };
      if (onDeviceParams) {
        this.onDeviceParams = onDeviceParams;
        if (!this.onDeviceParams.createOptions) {
          this.onDeviceParams.createOptions = {
            expectedInputs: defaultExpectedInputs,
            expectedOutputs: defaultExpectedOutputs
          };
        } else {
          if (!this.onDeviceParams.createOptions.expectedInputs) {
            this.onDeviceParams.createOptions.expectedInputs = defaultExpectedInputs;
          }
          if (!this.onDeviceParams.createOptions.expectedOutputs) {
            this.onDeviceParams.createOptions.expectedOutputs = defaultExpectedOutputs;
          }
        }
      }
    }
    /**
     * Checks if a given request can be made on-device.
     *
     * Encapsulates a few concerns:
     *   the mode
     *   API existence
     *   prompt formatting
     *   model availability
     *
     *
     * Pros: callers needn't be concerned with details of on-device availability.</p>
     * Cons: this method spans a few concerns and splits request validation from usage.
     * If instance variables weren't already part of the API, we could consider a better
     * separation of concerns.
     */
    async isAvailable(request) {
      if (!this.mode) {
        logger2.debug(`On-device inference unavailable because mode is undefined.`);
        return false;
      }
      if (this.mode === InferenceMode.ONLY_IN_CLOUD) {
        logger2.debug(`On-device inference unavailable because mode is "only_in_cloud".`);
        return false;
      }
      const availability = await this.languageModelProvider?.availability(this.onDeviceParams.createOptions);
      if (this.mode === InferenceMode.ONLY_ON_DEVICE) {
        if (availability === Availability.UNAVAILABLE) {
          throw new AIError(AIErrorCode.API_NOT_ENABLED, "Local LanguageModel API not available in this environment.");
        } else if (availability === Availability.DOWNLOADABLE || availability === Availability.DOWNLOADING) {
          logger2.debug(`Waiting for download of LanguageModel to complete.`);
          try {
            await this.downloadPromise;
          } catch (e) {
            throw new AIError(AIErrorCode.ERROR, e.message);
          }
          return true;
        }
        return true;
      }
      if (availability !== Availability.AVAILABLE) {
        logger2.debug(`On-device inference unavailable because availability is "${availability}".`);
        return false;
      }
      if (!_ChromeAdapterImpl.isOnDeviceRequest(request)) {
        logger2.debug(`On-device inference unavailable because request is incompatible.`);
        return false;
      }
      return true;
    }
    /**
     * Generates content on device.
     *
     * @remarks
     * This is comparable to {@link GenerativeModel.generateContent} for generating content in
     * Cloud.
     * @param request - a standard Firebase AI {@link GenerateContentRequest}
     * @returns {@link Response}, so we can reuse common response formatting.
     */
    async generateContent(request) {
      const session = await this.createSession();
      const contents = await Promise.all(request.contents.map(_ChromeAdapterImpl.toLanguageModelMessage));
      const text = await session.prompt(contents, this.onDeviceParams.promptOptions);
      return _ChromeAdapterImpl.toResponse(text);
    }
    /**
     * Generates content stream on device.
     *
     * @remarks
     * This is comparable to {@link GenerativeModel.generateContentStream} for generating content in
     * Cloud.
     * @param request - a standard Firebase AI {@link GenerateContentRequest}
     * @returns {@link Response}, so we can reuse common response formatting.
     */
    async generateContentStream(request) {
      const session = await this.createSession();
      const contents = await Promise.all(request.contents.map(_ChromeAdapterImpl.toLanguageModelMessage));
      const stream = session.promptStreaming(contents, this.onDeviceParams.promptOptions);
      return _ChromeAdapterImpl.toStreamResponse(stream);
    }
    async countTokens(_request) {
      throw new AIError(AIErrorCode.REQUEST_ERROR, "Count Tokens is not yet available for on-device model.");
    }
    /**
     * Asserts inference for the given request can be performed by an on-device model.
     */
    static isOnDeviceRequest(request) {
      if (request.contents.length === 0) {
        logger2.debug("Empty prompt rejected for on-device inference.");
        return false;
      }
      for (const content of request.contents) {
        if (content.parts.some((part) => "functionResponse" in part)) {
          logger2.debug(`Content with a function response part rejected for on-device inference.`);
          return false;
        }
        for (const part of content.parts) {
          if ("inlineData" in part && part.inlineData && _ChromeAdapterImpl.SUPPORTED_MIME_TYPES.indexOf(part.inlineData.mimeType) === -1) {
            logger2.debug(`Unsupported mime type "${part.inlineData.mimeType}" rejected for on-device inference.`);
            return false;
          }
        }
      }
      return true;
    }
    /**
     * Encapsulates logic to get availability and download a model if one is downloadable.
     */
    async downloadIfAvailable(onDownloadProgress) {
      const availability = await this.languageModelProvider?.availability(this.onDeviceParams.createOptions);
      if (availability === Availability.DOWNLOADABLE || availability === Availability.DOWNLOADING) {
        this.download(onDownloadProgress);
      }
      return availability;
    }
    /**
     * Triggers out-of-band download of an on-device model.
     *
     * Chrome may automatically begin a download on startup or
     * it may trigger a download when code calls LanguageModel.create.
     *
     * Since Chrome manages the download, the SDK can only avoid redundant download requests by
     * tracking if a download has previously been requested.
     */
    download(onDownloadProgress) {
      if (this.downloadPromise) {
        return;
      }
      const options = { ...this.onDeviceParams.createOptions };
      if (options && !options.monitor && onDownloadProgress) {
        options.monitor = (m) => {
          m.addEventListener("downloadprogress", (e) => {
            onDownloadProgress(e.loaded);
          });
        };
      }
      this.downloadPromise = this.languageModelProvider?.create(options).finally(() => {
        this.downloadPromise = null;
      });
    }
    /**
     * Converts Firebase AI {@link Content} object to a Chrome {@link LanguageModelMessage} object.
     */
    static async toLanguageModelMessage(content) {
      const languageModelMessageContents = await Promise.all(content.parts.map(_ChromeAdapterImpl.toLanguageModelMessageContent));
      return {
        role: _ChromeAdapterImpl.toLanguageModelMessageRole(content.role),
        content: languageModelMessageContents
      };
    }
    /**
     * Converts a Firebase AI Part object to a Chrome LanguageModelMessageContent object.
     */
    static async toLanguageModelMessageContent(part) {
      if ("text" in part && typeof part.text === "string") {
        return {
          type: "text",
          value: part.text
        };
      } else if ("inlineData" in part && part.inlineData) {
        const formattedImageContent = await fetch(`data:${part.inlineData.mimeType};base64,${part.inlineData.data}`);
        const imageBlob = await formattedImageContent.blob();
        const imageBitmap = await createImageBitmap(imageBlob);
        return {
          type: "image",
          value: imageBitmap
        };
      }
      throw new AIError(AIErrorCode.REQUEST_ERROR, `Processing of this Part type is not currently supported.`);
    }
    /**
     * Converts a Firebase AI {@link Role} string to a {@link LanguageModelMessageRole} string.
     */
    static toLanguageModelMessageRole(role) {
      return role === "model" ? "assistant" : "user";
    }
    /**
     * Abstracts Chrome session creation.
     *
     * Chrome uses a multi-turn session for all inference. Firebase AI uses single-turn for all
     * inference. To map the Firebase AI API to Chrome's API, the SDK creates a new session for all
     * inference.
     *
     * Chrome will remove a model from memory if it's no longer in use, so this method ensures a
     * new session is created before an old session is destroyed.
     */
    async createSession() {
      if (!this.languageModelProvider) {
        throw new AIError(AIErrorCode.UNSUPPORTED, "Chrome AI requested for unsupported browser version.");
      }
      const newSession = await this.languageModelProvider.create(this.onDeviceParams.createOptions);
      if (this.oldSession) {
        this.oldSession.destroy();
      }
      this.oldSession = newSession;
      return newSession;
    }
    /**
     * Formats string returned by Chrome as a {@link Response} returned by Firebase AI.
     */
    static toResponse(text) {
      return {
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text }]
              }
            }
          ]
        })
      };
    }
    /**
     * Formats string stream returned by Chrome as SSE returned by Firebase AI.
     */
    static toStreamResponse(stream) {
      const encoder = new TextEncoder();
      return {
        body: stream.pipeThrough(new TransformStream({
          transform(chunk, controller) {
            const json = JSON.stringify({
              candidates: [
                {
                  content: {
                    role: "model",
                    parts: [{ text: chunk }]
                  }
                }
              ]
            });
            controller.enqueue(encoder.encode(`data: ${json}

`));
          }
        }))
      };
    }
  };
  ChromeAdapterImpl.SUPPORTED_MIME_TYPES = ["image/jpeg", "image/png"];
  function chromeAdapterFactory(mode, window2, params) {
    const globalObj = window2 || getGlobal();
    const languageModel = globalObj.LanguageModel;
    if (languageModel && mode) {
      return new ChromeAdapterImpl(languageModel, mode, params);
    }
  }
  var AIService = class {
    constructor(app, backend, authProvider, appCheckProvider, chromeAdapterFactory2) {
      this.app = app;
      this.backend = backend;
      this.chromeAdapterFactory = chromeAdapterFactory2;
      const appCheck = appCheckProvider?.getImmediate({ optional: true });
      const auth = authProvider?.getImmediate({ optional: true });
      this.auth = auth || null;
      this.appCheck = appCheck || null;
    }
    _delete() {
      return Promise.resolve();
    }
    set options(optionsToSet) {
      this._options = optionsToSet;
    }
    get options() {
      return this._options;
    }
  };
  function factory(container, { instanceIdentifier }) {
    if (!instanceIdentifier) {
      throw new AIError(AIErrorCode.ERROR, "AIService instance identifier is undefined.");
    }
    const backend = decodeInstanceIdentifier(instanceIdentifier);
    const app = container.getProvider("app").getImmediate();
    const auth = container.getProvider("auth-internal");
    const appCheckProvider = container.getProvider("app-check-internal");
    return new AIService(app, backend, auth, appCheckProvider, chromeAdapterFactory);
  }
  function initApiSettings(ai) {
    if (!ai.app?.options?.apiKey) {
      throw new AIError(AIErrorCode.NO_API_KEY, `The "apiKey" field is empty in the local Firebase config. Firebase AI requires this field to contain a valid API key.`);
    } else if (!ai.app?.options?.projectId) {
      throw new AIError(AIErrorCode.NO_PROJECT_ID, `The "projectId" field is empty in the local Firebase config. Firebase AI requires this field to contain a valid project ID.`);
    } else if (!ai.app?.options?.appId) {
      throw new AIError(AIErrorCode.NO_APP_ID, `The "appId" field is empty in the local Firebase config. Firebase AI requires this field to contain a valid app ID.`);
    }
    const apiSettings = {
      apiKey: ai.app.options.apiKey,
      project: ai.app.options.projectId,
      appId: ai.app.options.appId,
      automaticDataCollectionEnabled: ai.app.automaticDataCollectionEnabled,
      backend: ai.backend
    };
    if (_isFirebaseServerApp(ai.app) && ai.app.settings.appCheckToken) {
      const token = ai.app.settings.appCheckToken;
      apiSettings.getAppCheckToken = () => {
        return Promise.resolve({ token });
      };
    } else if (ai.appCheck) {
      if (ai.options?.useLimitedUseAppCheckTokens) {
        apiSettings.getAppCheckToken = () => ai.appCheck.getLimitedUseToken();
      } else {
        apiSettings.getAppCheckToken = () => ai.appCheck.getToken();
      }
    }
    if (ai.auth) {
      apiSettings.getAuthToken = () => ai.auth.getToken();
    }
    return apiSettings;
  }
  var AIModel = class _AIModel {
    /**
     * Constructs a new instance of the {@link AIModel} class.
     *
     * This constructor should only be called from subclasses that provide
     * a model API.
     *
     * @param ai - an {@link AI} instance.
     * @param modelName - The name of the model being used. It can be in one of the following formats:
     * - `my-model` (short name, will resolve to `publishers/google/models/my-model`)
     * - `models/my-model` (will resolve to `publishers/google/models/my-model`)
     * - `publishers/my-publisher/models/my-model` (fully qualified model name)
     *
     * @throws If the `apiKey` or `projectId` fields are missing in your
     * Firebase config.
     *
     * @internal
     */
    constructor(ai, modelName) {
      this._apiSettings = initApiSettings(ai);
      this.model = _AIModel.normalizeModelName(modelName, this._apiSettings.backend.backendType);
    }
    /**
     * Normalizes the given model name to a fully qualified model resource name.
     *
     * @param modelName - The model name to normalize.
     * @returns The fully qualified model resource name.
     *
     * @internal
     */
    static normalizeModelName(modelName, backendType) {
      if (backendType === BackendType.GOOGLE_AI) {
        return _AIModel.normalizeGoogleAIModelName(modelName);
      } else {
        return _AIModel.normalizeVertexAIModelName(modelName);
      }
    }
    /**
     * @internal
     */
    static normalizeGoogleAIModelName(modelName) {
      return `models/${modelName}`;
    }
    /**
     * @internal
     */
    static normalizeVertexAIModelName(modelName) {
      let model;
      if (modelName.includes("/")) {
        if (modelName.startsWith("models/")) {
          model = `publishers/google/${modelName}`;
        } else {
          model = modelName;
        }
      } else {
        model = `publishers/google/models/${modelName}`;
      }
      return model;
    }
  };
  var TIMEOUT_EXPIRED_MESSAGE = "Timeout has expired.";
  var ABORT_ERROR_NAME = "AbortError";
  var RequestURL = class {
    constructor(params) {
      this.params = params;
    }
    toString() {
      const url = new URL(this.baseUrl);
      url.pathname = this.pathname;
      url.search = this.queryParams.toString();
      return url.toString();
    }
    get pathname() {
      if (this.params.templateId) {
        return `${this.params.apiSettings.backend._getTemplatePath(this.params.apiSettings.project, this.params.templateId)}:${this.params.task}`;
      } else {
        return `${this.params.apiSettings.backend._getModelPath(this.params.apiSettings.project, this.params.model)}:${this.params.task}`;
      }
    }
    get baseUrl() {
      return this.params.singleRequestOptions?.baseUrl ?? `https://${DEFAULT_DOMAIN}`;
    }
    get queryParams() {
      const params = new URLSearchParams();
      if (this.params.stream) {
        params.set("alt", "sse");
      }
      return params;
    }
  };
  function getClientHeaders(url) {
    const loggingTags = [];
    loggingTags.push(`${LANGUAGE_TAG}/${PACKAGE_VERSION}`);
    loggingTags.push(`fire/${PACKAGE_VERSION}`);
    if (url.params.apiSettings.inferenceMode === InferenceMode.PREFER_ON_DEVICE || url.params.apiSettings.inferenceMode === InferenceMode.PREFER_IN_CLOUD) {
      loggingTags.push(HYBRID_TAG);
    }
    return loggingTags.join(" ");
  }
  async function getHeaders(url) {
    const headers = new Headers();
    headers.append("Content-Type", "application/json");
    headers.append("x-goog-api-client", getClientHeaders(url));
    headers.append("x-goog-api-key", url.params.apiSettings.apiKey);
    if (url.params.apiSettings.automaticDataCollectionEnabled) {
      headers.append("X-Firebase-Appid", url.params.apiSettings.appId);
    }
    if (url.params.apiSettings.getAppCheckToken) {
      const appCheckToken = await url.params.apiSettings.getAppCheckToken();
      if (appCheckToken) {
        headers.append("X-Firebase-AppCheck", appCheckToken.token);
        if (appCheckToken.error) {
          logger2.warn(`Unable to obtain a valid App Check token: ${appCheckToken.error.message}`);
        }
      }
    }
    if (url.params.apiSettings.getAuthToken) {
      const authToken = await url.params.apiSettings.getAuthToken();
      if (authToken) {
        headers.append("Authorization", `Firebase ${authToken.accessToken}`);
      }
    }
    return headers;
  }
  async function makeRequest(requestUrlParams, body) {
    const url = new RequestURL(requestUrlParams);
    let response;
    const externalSignal = requestUrlParams.singleRequestOptions?.signal;
    const timeoutMillis = requestUrlParams.singleRequestOptions?.timeout != null && requestUrlParams.singleRequestOptions.timeout >= 0 ? requestUrlParams.singleRequestOptions.timeout : DEFAULT_FETCH_TIMEOUT_MS;
    const internalAbortController = new AbortController();
    const fetchTimeoutId = setTimeout(() => {
      internalAbortController.abort(new DOMException(TIMEOUT_EXPIRED_MESSAGE, ABORT_ERROR_NAME));
      logger2.debug(`Aborting request to ${url} due to timeout (${timeoutMillis}ms)`);
    }, timeoutMillis);
    const combinedSignal = AbortSignal.any(externalSignal ? [externalSignal, internalAbortController.signal] : [internalAbortController.signal]);
    if (externalSignal && externalSignal.aborted) {
      clearTimeout(fetchTimeoutId);
      throw new DOMException(externalSignal.reason ?? "Aborted externally before fetch", ABORT_ERROR_NAME);
    }
    try {
      const fetchOptions = {
        method: "POST",
        headers: await getHeaders(url),
        signal: combinedSignal,
        body
      };
      response = await fetch(url.toString(), fetchOptions);
      if (!response.ok) {
        let message = "";
        let errorDetails;
        try {
          const json = await response.json();
          message = json.error.message;
          if (json.error.details) {
            message += ` ${JSON.stringify(json.error.details)}`;
            errorDetails = json.error.details;
          }
        } catch (e) {
        }
        if (response.status === 403 && errorDetails && errorDetails.some((detail) => detail.reason === "SERVICE_DISABLED") && errorDetails.some((detail) => detail.links?.[0]?.description.includes("Google developers console API activation"))) {
          throw new AIError(AIErrorCode.API_NOT_ENABLED, `The Firebase AI SDK requires the Firebase AI API ('firebasevertexai.googleapis.com') to be enabled in your Firebase project. Enable this API by visiting the Firebase Console at https://console.firebase.google.com/project/${url.params.apiSettings.project}/ailogic/ and clicking "Get started". If you enabled this API recently, wait a few minutes for the action to propagate to our systems and then retry.`, {
            status: response.status,
            statusText: response.statusText,
            errorDetails
          });
        }
        throw new AIError(AIErrorCode.FETCH_ERROR, `Error fetching from ${url}: [${response.status} ${response.statusText}] ${message}`, {
          status: response.status,
          statusText: response.statusText,
          errorDetails
        });
      }
    } catch (e) {
      let err = e;
      if (e.code !== AIErrorCode.FETCH_ERROR && e.code !== AIErrorCode.API_NOT_ENABLED && e instanceof Error && e.name !== ABORT_ERROR_NAME) {
        err = new AIError(AIErrorCode.ERROR, `Error fetching from ${url.toString()}: ${e.message}`);
        err.stack = e.stack;
      }
      throw err;
    } finally {
      clearTimeout(fetchTimeoutId);
    }
    return response;
  }
  function hasValidCandidates(response) {
    if (response.candidates && response.candidates.length > 0) {
      if (response.candidates.length > 1) {
        logger2.warn(`This response had ${response.candidates.length} candidates. Returning text from the first candidate only. Access response.candidates directly to use the other candidates.`);
      }
      if (hadBadFinishReason(response.candidates[0])) {
        throw new AIError(AIErrorCode.RESPONSE_ERROR, `Response error: ${formatBlockErrorMessage(response)}. Response body stored in error.response`, {
          response
        });
      }
      return true;
    } else {
      return false;
    }
  }
  function assignPartType(part) {
    if ("type" in part && part.type) {
      return part;
    } else if (part.text !== void 0) {
      return { ...part, type: "text" };
    } else if (part.inlineData !== void 0) {
      return { ...part, type: "inlineData" };
    } else if (part.functionCall !== void 0) {
      return { ...part, type: "functionCall" };
    } else if (part.functionResponse !== void 0) {
      return { ...part, type: "functionResponse" };
    } else if (part.fileData !== void 0) {
      return { ...part, type: "fileData" };
    } else if (part.executableCode !== void 0) {
      return { ...part, type: "executableCode" };
    } else if (part.codeExecutionResult !== void 0) {
      return { ...part, type: "codeExecutionResult" };
    }
    return part;
  }
  function createEnhancedContentResponse(response, inferenceSource = InferenceSource.IN_CLOUD) {
    if (response.candidates?.[0] && !response.candidates[0].hasOwnProperty("index")) {
      response.candidates[0].index = 0;
    }
    if (response.candidates) {
      for (const candidate of response.candidates) {
        if (candidate.content?.parts) {
          candidate.content.parts = candidate.content.parts.map(assignPartType);
        }
      }
    }
    const responseWithHelpers = addHelpers(response);
    responseWithHelpers.inferenceSource = inferenceSource;
    return responseWithHelpers;
  }
  function addHelpers(response) {
    response.text = () => {
      if (hasValidCandidates(response)) {
        return getText(response, (part) => !("thought" in part && part.thought));
      } else if (response.promptFeedback) {
        throw new AIError(AIErrorCode.RESPONSE_ERROR, `Text not available. ${formatBlockErrorMessage(response)}`, {
          response
        });
      }
      return "";
    };
    response.thoughtSummary = () => {
      if (hasValidCandidates(response)) {
        const result = getText(response, (part) => !!("thought" in part && part.thought));
        return result === "" ? void 0 : result;
      } else if (response.promptFeedback) {
        throw new AIError(AIErrorCode.RESPONSE_ERROR, `Thought summary not available. ${formatBlockErrorMessage(response)}`, {
          response
        });
      }
      return void 0;
    };
    response.inlineDataParts = () => {
      if (hasValidCandidates(response)) {
        return getInlineDataParts(response);
      } else if (response.promptFeedback) {
        throw new AIError(AIErrorCode.RESPONSE_ERROR, `Data not available. ${formatBlockErrorMessage(response)}`, {
          response
        });
      }
      return void 0;
    };
    response.functionCalls = () => {
      if (hasValidCandidates(response)) {
        return getFunctionCalls(response);
      } else if (response.promptFeedback) {
        throw new AIError(AIErrorCode.RESPONSE_ERROR, `Function call not available. ${formatBlockErrorMessage(response)}`, {
          response
        });
      }
      return void 0;
    };
    return response;
  }
  function getText(response, partFilter) {
    const textStrings = [];
    if (response.candidates?.[0].content?.parts) {
      for (const part of response.candidates?.[0].content?.parts) {
        const typedPart = assignPartType(part);
        if (typedPart.type === "text" && partFilter(typedPart)) {
          textStrings.push(typedPart.text);
        }
      }
    }
    if (textStrings.length > 0) {
      return textStrings.join("");
    } else {
      return "";
    }
  }
  function getFunctionCalls(response) {
    if (!response) {
      return void 0;
    }
    const functionCalls = [];
    if (response.candidates?.[0].content?.parts) {
      for (const part of response.candidates?.[0].content?.parts) {
        const typedPart = assignPartType(part);
        if (typedPart.type === "functionCall") {
          functionCalls.push(typedPart.functionCall);
        }
      }
    }
    if (functionCalls.length > 0) {
      return functionCalls;
    } else {
      return void 0;
    }
  }
  function getInlineDataParts(response) {
    const data = [];
    if (response.candidates?.[0].content?.parts) {
      for (const part of response.candidates?.[0].content?.parts) {
        const typedPart = assignPartType(part);
        if (typedPart.type === "inlineData") {
          data.push(typedPart);
        }
      }
    }
    if (data.length > 0) {
      return data;
    } else {
      return void 0;
    }
  }
  var badFinishReasons = [
    FinishReason.RECITATION,
    FinishReason.SAFETY,
    FinishReason.BLOCKLIST,
    FinishReason.PROHIBITED_CONTENT,
    FinishReason.SPII,
    FinishReason.MALFORMED_FUNCTION_CALL,
    FinishReason.IMAGE_SAFETY,
    FinishReason.IMAGE_PROHIBITED_CONTENT,
    FinishReason.IMAGE_OTHER,
    FinishReason.NO_IMAGE,
    FinishReason.IMAGE_RECITATION,
    FinishReason.LANGUAGE,
    FinishReason.UNEXPECTED_TOOL_CALL,
    FinishReason.TOO_MANY_TOOL_CALLS,
    FinishReason.MISSING_THOUGHT_SIGNATURE,
    FinishReason.MALFORMED_RESPONSE
  ];
  function hadBadFinishReason(candidate) {
    return !!candidate.finishReason && badFinishReasons.some((reason) => reason === candidate.finishReason);
  }
  function formatBlockErrorMessage(response) {
    let message = "";
    if ((!response.candidates || response.candidates.length === 0) && response.promptFeedback) {
      message += "Response was blocked";
      if (response.promptFeedback?.blockReason) {
        message += ` due to ${response.promptFeedback.blockReason}`;
      }
      if (response.promptFeedback?.blockReasonMessage) {
        message += `: ${response.promptFeedback.blockReasonMessage}`;
      }
    } else if (response.candidates?.[0]) {
      const firstCandidate = response.candidates[0];
      if (hadBadFinishReason(firstCandidate)) {
        message += `Candidate was blocked due to ${firstCandidate.finishReason}`;
        if (firstCandidate.finishMessage) {
          message += `: ${firstCandidate.finishMessage}`;
        }
      }
    }
    return message;
  }
  function formatSystemInstruction(input) {
    if (input == null) {
      return void 0;
    } else if (typeof input === "string") {
      return {
        role: "system",
        parts: [{ type: "text", text: input }]
      };
    } else if (input.type === "text" || "text" in input && typeof input.text === "string") {
      const part = deepCopy(assignPartType(input));
      return { role: "system", parts: [part] };
    } else if (input.parts) {
      const parts = input.parts.map((p) => deepCopy(assignPartType(p)));
      if (!input.role) {
        return { role: "system", parts };
      } else {
        return { ...input, parts };
      }
    }
  }
  function formatNewContent(request) {
    let newParts = [];
    if (typeof request === "string") {
      newParts = [{ type: "text", text: request }];
    } else {
      for (const partOrString of request) {
        if (typeof partOrString === "string") {
          newParts.push({ type: "text", text: partOrString });
        } else {
          newParts.push(deepCopy(assignPartType(partOrString)));
        }
      }
    }
    return assignRoleToPartsAndValidateSendMessageRequest(newParts);
  }
  function assignRoleToPartsAndValidateSendMessageRequest(parts) {
    const content = { role: "user", parts: [] };
    let hasUserContent = false;
    let hasFunctionContent = false;
    for (const part of parts) {
      if (part.type === "functionResponse" || "functionResponse" in part) {
        hasFunctionContent = true;
      } else {
        hasUserContent = true;
      }
      content.parts.push(part);
    }
    if (hasUserContent && hasFunctionContent) {
      throw new AIError(AIErrorCode.INVALID_CONTENT, "Within a single message, FunctionResponse cannot be mixed with other type of Part in the request for sending chat message.");
    }
    if (!hasUserContent && !hasFunctionContent) {
      throw new AIError(AIErrorCode.INVALID_CONTENT, "No Content is provided for sending chat message.");
    }
    return content;
  }
  function formatGenerateContentInput(params) {
    let formattedRequest;
    if (params.contents) {
      const request = params;
      formattedRequest = {
        ...request,
        contents: request.contents.map((content) => ({
          ...content,
          parts: content.parts ? content.parts.map(assignPartType) : []
        }))
      };
    } else {
      const content = formatNewContent(params);
      formattedRequest = { contents: [content] };
    }
    if (params.systemInstruction) {
      formattedRequest.systemInstruction = formatSystemInstruction(params.systemInstruction);
    }
    return formattedRequest;
  }
  function cleanFunctionResponseForWire(fnResponse) {
    if (fnResponse.parts && Array.isArray(fnResponse.parts)) {
      return {
        ...fnResponse,
        parts: fnResponse.parts.map(stripPartType)
      };
    }
    return fnResponse;
  }
  function stripPartType(part) {
    let wirePart;
    if ("type" in part) {
      const { type: _type, ...rest } = part;
      wirePart = rest;
    } else {
      wirePart = part;
    }
    if (wirePart.functionResponse) {
      wirePart = {
        ...wirePart,
        functionResponse: cleanFunctionResponseForWire(wirePart.functionResponse)
      };
    }
    return wirePart;
  }
  function cleanContentForWire(content) {
    if (!content.parts) {
      return content;
    }
    return {
      ...content,
      parts: content.parts.map(stripPartType)
    };
  }
  function cleanSystemInstructionForWire(systemInstruction) {
    if (systemInstruction == null || typeof systemInstruction === "string") {
      return systemInstruction;
    }
    if ("parts" in systemInstruction && Array.isArray(systemInstruction.parts)) {
      return cleanContentForWire(systemInstruction);
    }
    return stripPartType(systemInstruction);
  }
  function cleanGenerateContentRequestForWire(request) {
    const cleaned = { ...request };
    if (cleaned.contents) {
      cleaned.contents = cleaned.contents.map(cleanContentForWire);
    }
    if (cleaned.systemInstruction) {
      cleaned.systemInstruction = cleanSystemInstructionForWire(cleaned.systemInstruction);
    }
    return cleaned;
  }
  function cleanCountTokensRequestForWire(request) {
    const cleaned = { ...request };
    if (cleaned.contents) {
      cleaned.contents = cleaned.contents.map(cleanContentForWire);
    }
    if (cleaned.systemInstruction) {
      cleaned.systemInstruction = cleanSystemInstructionForWire(cleaned.systemInstruction);
    }
    return cleaned;
  }
  function mapGenerateContentRequest(generateContentRequest) {
    generateContentRequest.safetySettings?.forEach((safetySetting) => {
      if (safetySetting.method) {
        throw new AIError(AIErrorCode.UNSUPPORTED, "SafetySetting.method is not supported in the the Gemini Developer API. Please remove this property.");
      }
    });
    if (generateContentRequest.generationConfig?.topK) {
      const roundedTopK = Math.round(generateContentRequest.generationConfig.topK);
      if (roundedTopK !== generateContentRequest.generationConfig.topK) {
        logger2.warn("topK in GenerationConfig has been rounded to the nearest integer to match the format for requests to the Gemini Developer API.");
        generateContentRequest.generationConfig.topK = roundedTopK;
      }
    }
    return generateContentRequest;
  }
  function mapGenerateContentResponse(googleAIResponse) {
    const generateContentResponse = {
      candidates: googleAIResponse.candidates ? mapGenerateContentCandidates(googleAIResponse.candidates) : void 0,
      promptFeedback: googleAIResponse.promptFeedback ? mapPromptFeedback(googleAIResponse.promptFeedback) : void 0,
      usageMetadata: googleAIResponse.usageMetadata
    };
    return generateContentResponse;
  }
  function mapCountTokensRequest(countTokensRequest, model) {
    const mappedCountTokensRequest = {
      generateContentRequest: {
        model,
        ...countTokensRequest
      }
    };
    return mappedCountTokensRequest;
  }
  function mapGenerateContentCandidates(candidates) {
    const mappedCandidates = [];
    let mappedSafetyRatings;
    if (mappedCandidates) {
      candidates.forEach((candidate) => {
        let citationMetadata;
        if (candidate.citationMetadata) {
          citationMetadata = {
            citations: candidate.citationMetadata.citationSources
          };
        }
        if (candidate.safetyRatings) {
          mappedSafetyRatings = candidate.safetyRatings.map((safetyRating) => {
            return {
              ...safetyRating,
              severity: safetyRating.severity ?? HarmSeverity.HARM_SEVERITY_UNSUPPORTED,
              probabilityScore: safetyRating.probabilityScore ?? 0,
              severityScore: safetyRating.severityScore ?? 0
            };
          });
        }
        if (candidate.content?.parts?.some((part) => "videoMetadata" in part && part.videoMetadata)) {
          throw new AIError(AIErrorCode.UNSUPPORTED, "Part.videoMetadata is not supported in the Gemini Developer API. Please remove this property.");
        }
        const mappedCandidate = {
          index: candidate.index,
          content: candidate.content,
          finishReason: candidate.finishReason,
          finishMessage: candidate.finishMessage,
          safetyRatings: mappedSafetyRatings,
          citationMetadata,
          groundingMetadata: candidate.groundingMetadata,
          urlContextMetadata: candidate.urlContextMetadata
        };
        mappedCandidates.push(mappedCandidate);
      });
    }
    return mappedCandidates;
  }
  function mapPromptFeedback(promptFeedback) {
    const mappedSafetyRatings = [];
    (promptFeedback.safetyRatings ?? []).forEach((safetyRating) => {
      mappedSafetyRatings.push({
        category: safetyRating.category,
        probability: safetyRating.probability,
        severity: safetyRating.severity ?? HarmSeverity.HARM_SEVERITY_UNSUPPORTED,
        probabilityScore: safetyRating.probabilityScore ?? 0,
        severityScore: safetyRating.severityScore ?? 0,
        blocked: safetyRating.blocked
      });
    });
    const mappedPromptFeedback = {
      blockReason: promptFeedback.blockReason,
      safetyRatings: mappedSafetyRatings,
      blockReasonMessage: promptFeedback.blockReasonMessage
    };
    return mappedPromptFeedback;
  }
  var responseLineRE = /^data\: (.*)(?:\n\n|\r\r|\r\n\r\n)/;
  async function processStream(response, apiSettings, inferenceSource) {
    const inputStream = response.body.pipeThrough(new TextDecoderStream("utf8", { fatal: true }));
    const responseStream = getResponseStream(inputStream);
    const [stream1, stream2] = responseStream.tee();
    const { response: internalResponse, firstValue } = await processStreamInternal(stream2, apiSettings, inferenceSource);
    return {
      stream: generateResponseSequence(stream1, apiSettings, inferenceSource),
      response: internalResponse,
      firstValue
    };
  }
  async function processStreamInternal(stream, apiSettings, inferenceSource) {
    const [streamForPeek, streamForAggregation] = stream.tee();
    const reader = streamForPeek.getReader();
    const { value } = await reader.read();
    return {
      firstValue: value,
      response: getResponsePromise(streamForAggregation, apiSettings, inferenceSource)
    };
  }
  async function getResponsePromise(stream, apiSettings, inferenceSource) {
    const allResponses = [];
    const reader = stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        let generateContentResponse = aggregateResponses(allResponses);
        if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
          generateContentResponse = mapGenerateContentResponse(generateContentResponse);
        }
        return createEnhancedContentResponse(generateContentResponse, inferenceSource);
      }
      allResponses.push(value);
    }
  }
  async function* generateResponseSequence(stream, apiSettings, inferenceSource) {
    const reader = stream.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      let enhancedResponse;
      if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
        enhancedResponse = createEnhancedContentResponse(mapGenerateContentResponse(value), inferenceSource);
      } else {
        enhancedResponse = createEnhancedContentResponse(value, inferenceSource);
      }
      const firstCandidate = enhancedResponse.candidates?.[0];
      if (!firstCandidate?.content?.parts && !firstCandidate?.finishReason && !firstCandidate?.citationMetadata && !firstCandidate?.urlContextMetadata) {
        continue;
      }
      yield enhancedResponse;
    }
  }
  function getResponseStream(inputStream) {
    const reader = inputStream.getReader();
    const stream = new ReadableStream({
      start(controller) {
        let currentText = "";
        return pump();
        function pump() {
          return reader.read().then(({ value, done }) => {
            if (done) {
              if (currentText.trim()) {
                controller.error(new AIError(AIErrorCode.PARSE_FAILED, "Failed to parse stream"));
                return;
              }
              controller.close();
              return;
            }
            currentText += value;
            let match = currentText.match(responseLineRE);
            let parsedResponse;
            while (match) {
              try {
                parsedResponse = JSON.parse(match[1]);
              } catch (e) {
                controller.error(new AIError(AIErrorCode.PARSE_FAILED, `Error parsing JSON response: "${match[1]}`));
                return;
              }
              controller.enqueue(parsedResponse);
              currentText = currentText.substring(match[0].length);
              match = currentText.match(responseLineRE);
            }
            return pump();
          });
        }
      }
    });
    return stream;
  }
  function aggregateResponses(responses) {
    const lastResponse = responses[responses.length - 1];
    const aggregatedResponse = {
      promptFeedback: lastResponse?.promptFeedback
    };
    for (const response of responses) {
      if (response.candidates) {
        for (const candidate of response.candidates) {
          const i = candidate.index || 0;
          if (!aggregatedResponse.candidates) {
            aggregatedResponse.candidates = [];
          }
          if (!aggregatedResponse.candidates[i]) {
            aggregatedResponse.candidates[i] = {
              index: candidate.index
            };
          }
          aggregatedResponse.candidates[i].citationMetadata = candidate.citationMetadata;
          aggregatedResponse.candidates[i].finishReason = candidate.finishReason;
          aggregatedResponse.candidates[i].finishMessage = candidate.finishMessage;
          aggregatedResponse.candidates[i].safetyRatings = candidate.safetyRatings;
          aggregatedResponse.candidates[i].groundingMetadata = candidate.groundingMetadata;
          const urlContextMetadata = candidate.urlContextMetadata;
          if (typeof urlContextMetadata === "object" && urlContextMetadata !== null && Object.keys(urlContextMetadata).length > 0) {
            aggregatedResponse.candidates[i].urlContextMetadata = urlContextMetadata;
          }
          if (candidate.content) {
            if (!candidate.content.parts) {
              continue;
            }
            if (!aggregatedResponse.candidates[i].content) {
              aggregatedResponse.candidates[i].content = {
                role: candidate.content.role || "user",
                parts: []
              };
            }
            for (const part of candidate.content.parts) {
              if ("text" in part && part.text === "") {
                continue;
              }
              if (Object.keys(part).length === 0) {
                throw new AIError(AIErrorCode.INVALID_CONTENT, "Part should have at least one property, but there are none. This is likely caused by a malformed response from the backend.");
              }
              const newPart = assignPartType({ ...part });
              if (Object.keys(newPart).length > 0) {
                aggregatedResponse.candidates[i].content.parts.push(newPart);
              }
            }
          }
        }
      }
    }
    return aggregatedResponse;
  }
  var errorsCausingFallback = [
    // most network errors
    AIErrorCode.FETCH_ERROR,
    // fallback code for all other errors in makeRequest
    AIErrorCode.ERROR,
    // error due to API not being enabled in project
    AIErrorCode.API_NOT_ENABLED
  ];
  async function callCloudOrDevice(request, chromeAdapter, onDeviceCall, inCloudCall) {
    if (!chromeAdapter) {
      return {
        response: await inCloudCall(),
        inferenceSource: InferenceSource.IN_CLOUD
      };
    }
    switch (chromeAdapter.mode) {
      case InferenceMode.ONLY_ON_DEVICE:
        if (await chromeAdapter.isAvailable(request)) {
          return {
            response: await onDeviceCall(),
            inferenceSource: InferenceSource.ON_DEVICE
          };
        }
        throw new AIError(AIErrorCode.UNSUPPORTED, "Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.");
      case InferenceMode.ONLY_IN_CLOUD:
        return {
          response: await inCloudCall(),
          inferenceSource: InferenceSource.IN_CLOUD
        };
      case InferenceMode.PREFER_IN_CLOUD:
        try {
          return {
            response: await inCloudCall(),
            inferenceSource: InferenceSource.IN_CLOUD
          };
        } catch (e) {
          if (e instanceof AIError && errorsCausingFallback.includes(e.code) && await chromeAdapter.isAvailable(request)) {
            return {
              response: await onDeviceCall(),
              inferenceSource: InferenceSource.ON_DEVICE
            };
          }
          throw e;
        }
      case InferenceMode.PREFER_ON_DEVICE:
        if (await chromeAdapter.isAvailable(request)) {
          return {
            response: await onDeviceCall(),
            inferenceSource: InferenceSource.ON_DEVICE
          };
        }
        return {
          response: await inCloudCall(),
          inferenceSource: InferenceSource.IN_CLOUD
        };
      default:
        throw new AIError(AIErrorCode.ERROR, `Unexpected infererence mode: ${chromeAdapter.mode}`);
    }
  }
  async function generateContentStreamOnCloud(apiSettings, model, params, singleRequestOptions) {
    params = cleanGenerateContentRequestForWire(params);
    if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
      params = mapGenerateContentRequest(params);
    }
    return makeRequest({
      task: "streamGenerateContent",
      model,
      apiSettings,
      stream: true,
      singleRequestOptions
    }, JSON.stringify(params));
  }
  async function generateContentStream(apiSettings, model, params, chromeAdapter, singleRequestOptions) {
    const callResult = await callCloudOrDevice(params, chromeAdapter, () => chromeAdapter.generateContentStream(params), () => generateContentStreamOnCloud(apiSettings, model, params, singleRequestOptions));
    return processStream(callResult.response, apiSettings, callResult.inferenceSource);
  }
  async function generateContentOnCloud(apiSettings, model, params, singleRequestOptions) {
    params = cleanGenerateContentRequestForWire(params);
    if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
      params = mapGenerateContentRequest(params);
    }
    return makeRequest({
      model,
      task: "generateContent",
      apiSettings,
      stream: false,
      singleRequestOptions
    }, JSON.stringify(params));
  }
  async function generateContent(apiSettings, model, params, chromeAdapter, singleRequestOptions) {
    const callResult = await callCloudOrDevice(params, chromeAdapter, () => chromeAdapter.generateContent(params), () => generateContentOnCloud(apiSettings, model, params, singleRequestOptions));
    const generateContentResponse = await processGenerateContentResponse(callResult.response, apiSettings);
    const enhancedResponse = createEnhancedContentResponse(generateContentResponse, callResult.inferenceSource);
    return {
      response: enhancedResponse
    };
  }
  async function processGenerateContentResponse(response, apiSettings) {
    const responseJson = await response.json();
    if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
      return mapGenerateContentResponse(responseJson);
    } else {
      return responseJson;
    }
  }
  var SILENT_ERROR = "SILENT_ERROR";
  var DEFAULT_MAX_SEQUENTIAL_FUNCTION_CALLS = 10;
  var ChatSessionBase = class {
    constructor(apiSettings, params, requestOptions) {
      this.params = params;
      this.requestOptions = requestOptions;
      this._history = [];
      this._sendPromise = Promise.resolve();
      this._apiSettings = apiSettings;
    }
    /**
     * Gets the chat history so far. Blocked prompts are not added to history.
     * Neither blocked candidates nor the prompts that generated them are added
     * to history.
     */
    async getHistory() {
      await this._sendPromise;
      return deepCopy(this._history).map((content) => ({
        ...content,
        parts: content.parts ? content.parts.map(assignPartType) : []
      }));
    }
    /**
     * Sends a chat message and receives a non-streaming
     * {@link GenerateContentResult}
     * @internal
     */
    async _sendMessage(request, singleRequestOptions) {
      let finalResult = {};
      await this._sendPromise;
      const tempHistory = [];
      this._sendPromise = this._sendPromise.then(async () => {
        let functionCalls;
        let functionCallTurnCount = 0;
        const functionCallMaxTurns = this.requestOptions?.maxSequentialFunctionCalls ?? DEFAULT_MAX_SEQUENTIAL_FUNCTION_CALLS;
        do {
          let formattedContent;
          if (functionCalls) {
            functionCallTurnCount++;
            const functionResponseParts = await this._callFunctionsAsNeeded(functionCalls);
            formattedContent = formatNewContent(functionResponseParts);
          } else {
            formattedContent = formatNewContent(request);
          }
          const formattedRequest = this._formatRequest(formattedContent, [
            ...tempHistory
          ]);
          tempHistory.push(formattedContent);
          const result = await this._callGenerateContent(formattedRequest, singleRequestOptions);
          if (result) {
            finalResult = result;
            functionCalls = this._getCallableFunctionCalls(result.response);
            if (result.response.candidates && result.response.candidates.length > 0) {
              const responseContent = {
                parts: result.response.candidates?.[0].content.parts || [],
                // Response seems to come back without a role set.
                role: result.response.candidates?.[0].content.role || "model"
              };
              tempHistory.push(deepCopy(responseContent));
            } else {
              const blockErrorMessage = formatBlockErrorMessage(result.response);
              if (blockErrorMessage) {
                logger2.warn(`sendMessage() was unsuccessful. ${blockErrorMessage}. Inspect response object for details.`);
              }
            }
          } else {
            functionCalls = void 0;
          }
        } while (functionCalls && functionCallTurnCount < functionCallMaxTurns);
        if (functionCalls && functionCallTurnCount >= functionCallMaxTurns) {
          logger2.warn(`Automatic function calling exceeded the limit of ${functionCallMaxTurns} function calls. Returning last model response.`);
        }
      });
      await this._sendPromise;
      this._history = this._history.concat(tempHistory);
      return finalResult;
    }
    /**
     * Sends a chat message and receives the response as a
     * {@link GenerateContentStreamResult} containing an iterable stream
     * and a response promise.
     * @internal
     */
    async _sendMessageStream(request, singleRequestOptions) {
      await this._sendPromise;
      const tempHistory = [];
      const callGenerateContentStream = async () => {
        let functionCalls;
        let functionCallTurnCount = 0;
        const functionCallMaxTurns = this.requestOptions?.maxSequentialFunctionCalls ?? DEFAULT_MAX_SEQUENTIAL_FUNCTION_CALLS;
        let result;
        do {
          let formattedContent;
          if (functionCalls) {
            functionCallTurnCount++;
            const functionResponseParts = await this._callFunctionsAsNeeded(functionCalls);
            formattedContent = formatNewContent(functionResponseParts);
          } else {
            formattedContent = formatNewContent(request);
          }
          const formattedRequest = this._formatRequest(formattedContent, [
            ...tempHistory
          ]);
          tempHistory.push(formattedContent);
          result = await this._callGenerateContentStream(formattedRequest, singleRequestOptions);
          functionCalls = this._getCallableFunctionCalls(result.firstValue);
          if (functionCalls && result.firstValue && result.firstValue.candidates && result.firstValue.candidates.length > 0) {
            const responseContent = {
              ...result.firstValue.candidates[0].content
            };
            if (!responseContent.role) {
              responseContent.role = "model";
            }
            tempHistory.push(responseContent);
          }
        } while (functionCalls && functionCallTurnCount < functionCallMaxTurns);
        if (functionCalls && functionCallTurnCount >= functionCallMaxTurns) {
          logger2.warn(`Automatic function calling exceeded the limit of ${functionCallMaxTurns} function calls. Returning last model response.`);
        }
        return { stream: result.stream, response: result.response };
      };
      const streamPromise = callGenerateContentStream();
      this._sendPromise = this._sendPromise.then(async () => streamPromise).catch((_ignored) => {
        throw new Error(SILENT_ERROR);
      }).then((streamResult) => streamResult.response).then((response) => {
        if (response.candidates && response.candidates.length > 0) {
          this._history = this._history.concat(tempHistory);
          const responseContent = { ...response.candidates[0].content };
          if (!responseContent.role) {
            responseContent.role = "model";
          }
          this._history.push(deepCopy(responseContent));
        } else {
          const blockErrorMessage = formatBlockErrorMessage(response);
          if (blockErrorMessage) {
            logger2.warn(`sendMessageStream() was unsuccessful. ${blockErrorMessage}. Inspect response object for details.`);
          }
        }
      }).catch((e) => {
        if (e.message !== SILENT_ERROR && e.name !== "AbortError") {
          logger2.error(e);
        }
      });
      return streamPromise;
    }
    /**
     * Get function calls that the SDK has references to actually call.
     * This is all-or-nothing. If the model is requesting multiple
     * function calls, all of them must have references in order for
     * automatic function calling to work.
     *
     * @internal
     */
    _getCallableFunctionCalls(response) {
      const functionDeclarationsTool = this.params?.tools?.find((tool) => tool.functionDeclarations);
      if (!functionDeclarationsTool?.functionDeclarations) {
        return;
      }
      const functionCalls = getFunctionCalls(response);
      if (!functionCalls) {
        return;
      }
      for (const functionCall of functionCalls) {
        const hasFunctionReference = functionDeclarationsTool.functionDeclarations?.some((declaration) => declaration.name === functionCall.name && typeof declaration.functionReference === "function");
        if (!hasFunctionReference) {
          return;
        }
      }
      return functionCalls;
    }
    /**
     * Call user-defined functions if requested by the model, and return
     * the response that should be sent to the model.
     * @internal
     */
    async _callFunctionsAsNeeded(functionCalls) {
      const activeCallList = [];
      const promiseList = [];
      const functionDeclarationsTool = this.params?.tools?.find((tool) => tool.functionDeclarations);
      if (functionDeclarationsTool && functionDeclarationsTool.functionDeclarations) {
        for (const functionCall of functionCalls) {
          const functionDeclaration = functionDeclarationsTool.functionDeclarations.find((declaration) => declaration.name === functionCall.name);
          if (functionDeclaration?.functionReference) {
            const results = Promise.resolve(functionDeclaration.functionReference(functionCall.args)).catch((e) => {
              const wrappedError = new AIError(AIErrorCode.ERROR, `Error in user-defined function "${functionDeclaration.name}": ${e.message}`);
              wrappedError.stack = e.stack;
              throw wrappedError;
            });
            activeCallList.push({
              name: functionCall.name,
              id: functionCall.id,
              results
            });
            promiseList.push(results);
          }
        }
        await Promise.all(promiseList);
        const functionResponseParts = [];
        for (const { name: name4, id, results } of activeCallList) {
          const functionResponse = {
            name: name4,
            response: await results
          };
          if (id) {
            functionResponse.id = id;
          }
          functionResponseParts.push({
            type: "functionResponse",
            functionResponse
          });
        }
        return functionResponseParts;
      } else {
        throw new AIError(AIErrorCode.REQUEST_ERROR, `No function declarations were provided in "tools".`);
      }
    }
  };
  var VALID_PART_FIELDS = [
    "text",
    "inlineData",
    "functionCall",
    "functionResponse",
    "thought",
    "thoughtSignature"
  ];
  var VALID_PARTS_PER_ROLE = {
    user: ["text", "inlineData", "functionResponse"],
    function: ["functionResponse"],
    model: ["text", "functionCall", "thought", "thoughtSignature"],
    // System instructions shouldn't be in history anyway.
    system: ["text"]
  };
  var VALID_PREVIOUS_CONTENT_ROLES = {
    user: ["model"],
    function: ["model"],
    model: ["user", "function"],
    // System instructions shouldn't be in history.
    system: []
  };
  function validateChatHistory(history) {
    let prevContent = null;
    for (const currContent of history) {
      const { role, parts } = currContent;
      if (!prevContent && role !== "user") {
        throw new AIError(AIErrorCode.INVALID_CONTENT, `First Content should be with role 'user', got ${role}`);
      }
      if (!POSSIBLE_ROLES.includes(role)) {
        throw new AIError(AIErrorCode.INVALID_CONTENT, `Each item should include role field. Got ${role} but valid roles are: ${JSON.stringify(POSSIBLE_ROLES)}`);
      }
      if (!Array.isArray(parts)) {
        throw new AIError(AIErrorCode.INVALID_CONTENT, `Content should have 'parts' property with an array of Parts`);
      }
      if (parts.length === 0) {
        throw new AIError(AIErrorCode.INVALID_CONTENT, `Each Content should have at least one part`);
      }
      const countFields = {
        text: 0,
        inlineData: 0,
        functionCall: 0,
        functionResponse: 0,
        thought: 0,
        thoughtSignature: 0,
        fileData: 0,
        executableCode: 0,
        codeExecutionResult: 0
      };
      for (const part of parts) {
        if (part.type) {
          countFields[part.type] += 1;
        } else {
          for (const key of [
            "text",
            "inlineData",
            "functionCall",
            "functionResponse",
            "fileData",
            "executableCode",
            "codeExecutionResult"
          ]) {
            if (key in part) {
              countFields[key] += 1;
            }
          }
        }
        if ("thought" in part && part.thought) {
          countFields.thought += 1;
        }
        if ("thoughtSignature" in part && part.thoughtSignature) {
          countFields.thoughtSignature += 1;
        }
      }
      const validParts = VALID_PARTS_PER_ROLE[role];
      for (const key of VALID_PART_FIELDS) {
        if (!validParts.includes(key) && countFields[key] > 0) {
          throw new AIError(AIErrorCode.INVALID_CONTENT, `Content with role '${role}' can't contain '${key}' part`);
        }
      }
      if (prevContent) {
        const validPreviousContentRoles = VALID_PREVIOUS_CONTENT_ROLES[role];
        if (!validPreviousContentRoles.includes(prevContent.role)) {
          throw new AIError(AIErrorCode.INVALID_CONTENT, `Content with role '${role}' can't follow '${prevContent.role}'. Valid previous roles: ${JSON.stringify(VALID_PREVIOUS_CONTENT_ROLES)}`);
        }
      }
      prevContent = currContent;
    }
  }
  var ChatSessionImpl = class extends ChatSessionBase {
    constructor(apiSettings, model, chromeAdapter, params, requestOptions) {
      super(apiSettings, params, requestOptions);
      this.model = model;
      this.chromeAdapter = chromeAdapter;
      this.params = params;
      this.requestOptions = requestOptions;
      if (params?.history) {
        validateChatHistory(params.history);
        this._history = deepCopy(params.history);
      }
      if (this.params?.systemInstruction != null) {
        this.params = {
          ...this.params,
          systemInstruction: formatSystemInstruction(this.params.systemInstruction)
        };
      }
    }
    /**
     * Format Content into a request for generateContent or
     * generateContentStream.
     * @internal
     */
    _formatRequest(incomingContent, tempHistory) {
      return {
        safetySettings: this.params?.safetySettings,
        generationConfig: this.params?.generationConfig,
        tools: this.params?.tools,
        toolConfig: this.params?.toolConfig,
        systemInstruction: this.params?.systemInstruction,
        contents: [...this._history, ...tempHistory, incomingContent]
      };
    }
    /**
     * Calls default generateContent() (versus a specialized one like
     * templateGenerateContent).
     * @internal
     */
    _callGenerateContent(formattedRequest, singleRequestOptions) {
      return generateContent(this._apiSettings, this.model, formattedRequest, this.chromeAdapter, {
        ...this.requestOptions,
        ...singleRequestOptions
      });
    }
    /**
     * Calls default generateContentStream() (versus a specialized one like
     * templateGenerateContentStream).
     * @internal
     */
    _callGenerateContentStream(formattedRequest, singleRequestOptions) {
      return generateContentStream(this._apiSettings, this.model, formattedRequest, this.chromeAdapter, {
        ...this.requestOptions,
        ...singleRequestOptions
      });
    }
    /**
     * Sends a chat message and receives a non-streaming
     * {@link GenerateContentResult}
     */
    async sendMessage(request, singleRequestOptions) {
      return this._sendMessage(request, singleRequestOptions);
    }
    /**
     * Sends a chat message and receives the response as a
     * {@link GenerateContentStreamResult} containing an iterable stream
     * and a response promise.
     */
    async sendMessageStream(request, singleRequestOptions) {
      return this._sendMessageStream(request, singleRequestOptions);
    }
  };
  async function countTokensOnCloud(apiSettings, model, params, singleRequestOptions) {
    params = cleanCountTokensRequestForWire(params);
    let body = "";
    if (apiSettings.backend.backendType === BackendType.GOOGLE_AI) {
      const mappedParams = mapCountTokensRequest(params, model);
      body = JSON.stringify(mappedParams);
    } else {
      body = JSON.stringify(params);
    }
    const response = await makeRequest({
      model,
      task: "countTokens",
      apiSettings,
      stream: false,
      singleRequestOptions
    }, body);
    return response.json();
  }
  async function countTokens(apiSettings, model, params, chromeAdapter, requestOptions) {
    if (chromeAdapter?.mode === InferenceMode.ONLY_ON_DEVICE) {
      throw new AIError(AIErrorCode.UNSUPPORTED, "countTokens() is not supported for on-device models.");
    }
    return countTokensOnCloud(apiSettings, model, params, requestOptions);
  }
  var GenerativeModel = class extends AIModel {
    constructor(ai, modelParams, requestOptions, chromeAdapter) {
      super(ai, modelParams.model);
      this.chromeAdapter = chromeAdapter;
      this.generationConfig = modelParams.generationConfig || {};
      validateGenerationConfig(this.generationConfig);
      this.safetySettings = modelParams.safetySettings || [];
      this.tools = modelParams.tools;
      this.toolConfig = modelParams.toolConfig;
      this.systemInstruction = formatSystemInstruction(modelParams.systemInstruction);
      this.requestOptions = requestOptions || {};
    }
    /**
     * Initializes on-device models.
     *
     * @remarks
     * This may trigger a download on first
     * use. Wait for this promise to complete before calling inference
     * methods if you want to ensure the device models are ready before
     * any calls. Calling inference methods before the device is ready
     * will result in a cloud fallback if `inferenceMode` is set to
     * `PREFER_ON_DEVICE`, and an error if set to `ONLY_ON_DEVICE`.
     *
     * IMPORTANT: This call must be made on or after a user has interacted
     * with the page (for example, through a button click or key press).
     * If it is called without a user interaction, and it requires a download,
     * this will cause an error.
     *
     * See the
     * {@link https://developer.chrome.com/docs/ai/prompt-api#use_the_prompt_api | Prompt API docs }
     * for more details on this requirement.
     *
     * @param onDownloadProgress - A callback called repeatedly as the
     * download progresses that provides a `progressValue` between 0
     * and 1 representing how much of the download is complete. This
     * will be ignored if `monitor` was populated in
     * {@link LanguageModelCreateOptions}.
     *
     * @public
     */
    async initializeDeviceModel(onDownloadProgress) {
      if (!this.chromeAdapter || this.chromeAdapter.mode === InferenceMode.ONLY_IN_CLOUD) {
        return;
      }
      const availability = await this.chromeAdapter.downloadIfAvailable(onDownloadProgress);
      if (availability === Availability.UNAVAILABLE) {
        const notEnabledError = new AIError(AIErrorCode.API_NOT_ENABLED, "Local LanguageModel API not available in this environment.");
        if (this.chromeAdapter.mode === InferenceMode.ONLY_ON_DEVICE) {
          throw notEnabledError;
        } else {
          logger2.debug(notEnabledError.message);
        }
      }
      await this.chromeAdapter.downloadPromise;
    }
    /**
     * Makes a single non-streaming call to the model
     * and returns an object containing a single {@link GenerateContentResponse}.
     */
    async generateContent(request, singleRequestOptions) {
      const formattedParams = formatGenerateContentInput(request);
      return generateContent(
        this._apiSettings,
        this.model,
        {
          generationConfig: this.generationConfig,
          safetySettings: this.safetySettings,
          tools: this.tools,
          toolConfig: this.toolConfig,
          systemInstruction: this.systemInstruction,
          ...formattedParams
        },
        this.chromeAdapter,
        // Merge request options
        {
          ...this.requestOptions,
          ...singleRequestOptions
        }
      );
    }
    /**
     * Makes a single streaming call to the model
     * and returns an object containing an iterable stream that iterates
     * over all chunks in the streaming response as well as
     * a promise that returns the final aggregated response.
     */
    async generateContentStream(request, singleRequestOptions) {
      const formattedParams = formatGenerateContentInput(request);
      const { stream, response } = await generateContentStream(
        this._apiSettings,
        this.model,
        {
          generationConfig: this.generationConfig,
          safetySettings: this.safetySettings,
          tools: this.tools,
          toolConfig: this.toolConfig,
          systemInstruction: this.systemInstruction,
          ...formattedParams
        },
        this.chromeAdapter,
        // Merge request options
        {
          ...this.requestOptions,
          ...singleRequestOptions
        }
      );
      return { stream, response };
    }
    /**
     * Gets a new {@link ChatSession} instance which can be used for
     * multi-turn chats.
     */
    startChat(startChatParams) {
      return new ChatSessionImpl(this._apiSettings, this.model, this.chromeAdapter, {
        tools: this.tools,
        toolConfig: this.toolConfig,
        systemInstruction: this.systemInstruction,
        generationConfig: this.generationConfig,
        safetySettings: this.safetySettings,
        /**
         * Overrides params inherited from GenerativeModel with those explicitly set in the
         * StartChatParams. For example, if startChatParams.generationConfig is set, it'll override
         * this.generationConfig.
         */
        ...startChatParams
      }, this.requestOptions);
    }
    /**
     * Counts the tokens in the provided request.
     */
    async countTokens(request, singleRequestOptions) {
      const formattedParams = formatGenerateContentInput(request);
      return countTokens(
        this._apiSettings,
        this.model,
        formattedParams,
        this.chromeAdapter,
        // Merge request options
        {
          ...this.requestOptions,
          ...singleRequestOptions
        }
      );
    }
  };
  function validateGenerationConfig(generationConfig) {
    if (
      // != allows for null and undefined. 0 is considered "set" by the model
      generationConfig.thinkingConfig?.thinkingBudget != null && generationConfig.thinkingConfig?.thinkingLevel
    ) {
      throw new AIError(AIErrorCode.UNSUPPORTED, `Cannot set both thinkingBudget and thinkingLevel in a config.`);
    }
    if (
      // != allows for null and undefined.
      generationConfig.responseSchema != null && generationConfig.responseJsonSchema != null
    ) {
      throw new AIError(AIErrorCode.UNSUPPORTED, `Cannot set both responseSchema and responseJsonSchema in a config.`);
    }
    if ((generationConfig.responseSchema != null || generationConfig.responseJsonSchema != null) && generationConfig.responseMimeType !== "application/json" && generationConfig.responseMimeType !== "text/x.enum") {
      throw new AIError(AIErrorCode.UNSUPPORTED, `responseMimeType must be set to "application/json" or "text/x.enum" if responseSchema or responseJsonSchema are set.`);
    }
  }
  var AUDIO_PROCESSOR_NAME = "audio-processor";
  var audioProcessorWorkletString = `
  class AudioProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.targetSampleRate = options.processorOptions.targetSampleRate;
      // 'sampleRate' is a global variable available inside the AudioWorkletGlobalScope,
      // representing the native sample rate of the AudioContext.
      this.inputSampleRate = sampleRate;
    }

    /**
     * This method is called by the browser's audio engine for each block of audio data.
     * Input is a single input, with a single channel (input[0][0]).
     */
    process(inputs) {
      const input = inputs[0];
      if (input && input.length > 0 && input[0].length > 0) {
        const pcmData = input[0]; // Float32Array of raw audio samples.
        
        // Simple linear interpolation for resampling.
        const resampled = new Float32Array(Math.round(pcmData.length * this.targetSampleRate / this.inputSampleRate));
        const ratio = pcmData.length / resampled.length;
        for (let i = 0; i < resampled.length; i++) {
          resampled[i] = pcmData[Math.floor(i * ratio)];
        }

        // Convert Float32 (-1, 1) samples to Int16 (-32768, 32767)
        const resampledInt16 = new Int16Array(resampled.length);
        for (let i = 0; i < resampled.length; i++) {
          const sample = Math.max(-1, Math.min(1, resampled[i]));
          if (sample < 0) {
            resampledInt16[i] = sample * 32768;
          } else {
            resampledInt16[i] = sample * 32767;
          }
        }
        
        this.port.postMessage(resampledInt16);
      }
      // Return true to keep the processor alive and processing the next audio block.
      return true;
    }
  }

  // Register the processor with a name that can be used to instantiate it from the main thread.
  registerProcessor('${AUDIO_PROCESSOR_NAME}', AudioProcessor);
`;
  function getAI(app = getApp(), options) {
    app = getModularInstance(app);
    const AIProvider = _getProvider(app, AI_TYPE);
    const backend = options?.backend ?? new GoogleAIBackend();
    const identifier = encodeInstanceIdentifier(backend);
    const aiInstance = AIProvider.getImmediate({
      identifier
    });
    const existingOptions = aiInstance.options;
    if (existingOptions) {
      const requested = options?.useLimitedUseAppCheckTokens;
      const existing = !!existingOptions.useLimitedUseAppCheckTokens;
      if (requested != null && !!requested !== existing) {
        throw new AIError(AIErrorCode.ALREADY_INITIALIZED, `getAI() has already been called for app "${app.name}" and this backend with useLimitedUseAppCheckTokens: ${existing}. This option cannot be changed after the AI instance has been initialized. Pass the desired options to the first getAI() call for this app and backend, or omit useLimitedUseAppCheckTokens to reuse the existing instance.`);
      }
      return aiInstance;
    }
    aiInstance.options = {
      useLimitedUseAppCheckTokens: options?.useLimitedUseAppCheckTokens ?? false
    };
    return aiInstance;
  }
  var hybridParamKeys = [
    "mode",
    "onDeviceParams",
    "inCloudParams"
  ];
  function getGenerativeModel(ai, modelParams, requestOptions) {
    const hybridParams = modelParams;
    let inCloudParams;
    if (hybridParams.mode) {
      for (const param of Object.keys(modelParams)) {
        if (!hybridParamKeys.includes(param)) {
          logger2.warn(`When a hybrid inference mode is specified (mode is currently set to ${hybridParams.mode}), "${param}" cannot be configured at the top level. Configuration for in-cloud and on-device must be done separately in inCloudParams and onDeviceParams. Configuration values set outside of inCloudParams and onDeviceParams will be ignored.`);
        }
      }
      inCloudParams = hybridParams.inCloudParams || {
        model: DEFAULT_HYBRID_IN_CLOUD_MODEL
      };
    } else {
      inCloudParams = modelParams;
    }
    if (!inCloudParams.model) {
      throw new AIError(AIErrorCode.NO_MODEL, `Must provide a model name. Example: getGenerativeModel({ model: 'my-model-name' })`);
    }
    const chromeAdapter = ai.chromeAdapterFactory?.(hybridParams.mode, typeof window === "undefined" ? void 0 : window, hybridParams.onDeviceParams);
    const generativeModel = new GenerativeModel(ai, inCloudParams, requestOptions, chromeAdapter);
    generativeModel._apiSettings.inferenceMode = hybridParams.mode;
    return generativeModel;
  }
  function registerAI() {
    _registerComponent(new Component(
      AI_TYPE,
      factory,
      "PUBLIC"
      /* ComponentType.PUBLIC */
    ).setMultipleInstances(true));
    registerVersion(name3, version2);
    registerVersion(name3, version2, "esm2020");
  }
  registerAI();

  // src/lib.js
  var PLACEHOLDER_CONFIG = {
    apiKey: "placeholder",
    projectId: "placeholder",
    appId: "placeholder"
  };
  var CLOUD_MODEL = "gemini-3.5-flash-lite";
  var TEXT_INPUTS = [{ type: "text", languages: ["en"] }];
  var IMAGE_INPUTS = [{ type: "text", languages: ["en"] }, { type: "image" }];
  var TEXT_OUTPUTS = [{ type: "text", languages: ["en"] }];
  var createOptions = (image = false) => ({
    expectedInputs: image ? IMAGE_INPUTS : TEXT_INPUTS,
    expectedOutputs: TEXT_OUTPUTS
  });
  var ROUTE_SCHEMA = {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: [
          "fill_remaining_rows",
          "close_tabs",
          "group_tabs",
          "reply_to_email",
          "navigate",
          "ask_user"
        ]
      },
      target_tab: { type: "integer" },
      refers_to: { type: "string" },
      sensitive: { type: "boolean" },
      route: { type: "string", enum: ["local", "cloud"] }
    },
    required: ["action", "target_tab", "refers_to", "sensitive", "route"]
  };
  var EXPECTED_ACTION = "fill_remaining_rows";
  var PICK_SCHEMA = {
    type: "string",
    enum: ["close_tabs", "group_tabs", "navigate", "fill_form", "ask_user"]
  };
  var EXPECTED_PICK = "close_tabs";
  function buildPickPrompt() {
    return [
      "Pick the action for the spoken command.",
      "OPEN TABS:",
      "1. Video - lo-fi mix (video.example/watch/1)",
      "2. Expense claim #4471 - Northwind travel portal (portal.northwind.example/expenses/4471)",
      "3. Video - keynote replay (video.example/watch/2)",
      '4. Inbox - "Receipts for Lisbon trip" (mail.example/inbox/18c2)',
      "5. Video - weeknight pasta (video.example/watch/3)",
      "",
      'COMMAND: "close the video tabs"'
    ].join("\n");
  }
  var TABS = [
    "Expense claim #4471 - Northwind travel portal (portal.northwind.example/expenses/4471) [active]",
    'Inbox - "Receipts for Lisbon trip" (mail.example/inbox/18c2)',
    "Lisbon offsite - itinerary (docs.example/d/itinerary)",
    "Flight confirmation XK2P9 (air.example/booking/XK2P9)",
    "Team calendar - November (calendar.example/month)",
    "Currency converter EUR to USD (rates.example/eur-usd)",
    "Expense policy 2026 (wiki.northwind.example/finance/policy)",
    "Project board - Q4 launch (board.example/q4)",
    "Search: per diem Portugal (search.example/?q=per+diem+portugal)",
    "Hotel Avenida - booking receipt (stay.example/receipt/88231)",
    "Chat - #travel-help (chat.example/c/travel-help)",
    "News - morning briefing (news.example/briefing)"
  ];
  var FILLER = [
    "scrolled down on tab 3 (Lisbon offsite - itinerary)",
    "switched to tab 5 (Team calendar - November)",
    'clicked "Next week" on tab 5',
    "switched to tab 7 (Expense policy 2026)",
    'scrolled to section "Meals and incidentals" on tab 7',
    'selected text "receipts are required above 25 EUR" on tab 7',
    "switched to tab 9 (Search: per diem Portugal)",
    'clicked result "Per diem rates by country" on tab 9',
    "switched to tab 11 (Chat - #travel-help)",
    "typed a 14-word message on tab 11 and pressed Enter",
    "switched to tab 6 (Currency converter EUR to USD)",
    'typed "412" into "Amount" on tab 6',
    "switched to tab 8 (Project board - Q4 launch)",
    'dragged card "Launch checklist" to column "In review" on tab 8',
    "switched to tab 12 (News - morning briefing)",
    "scrolled down on tab 12"
  ];
  var PATTERN = [
    'switched to tab 2 (Inbox - "Receipts for Lisbon trip")',
    'copied "Hotel Avenida, 412.00 EUR, 3 Nov"',
    "switched to tab 1 (Expense claim #4471)",
    'typed "Hotel Avenida" into "Vendor" (row 1)',
    'typed "412.00" into "Amount" (row 1)',
    'typed "2026-11-03" into "Date" (row 1)',
    "switched to tab 2",
    'copied "Taxi Aeroporto, 23.50 EUR, 3 Nov"',
    "switched to tab 1",
    'typed "Taxi Aeroporto" into "Vendor" (row 2)',
    'typed "23.50" into "Amount" (row 2)',
    'typed "2026-11-03" into "Date" (row 2)',
    "clicked empty row 3 on tab 1; the email on tab 2 lists 6 more receipts not yet entered"
  ];
  var clock = (i) => {
    const s = 11 * 3600 + 40 * 60 + i * 7;
    const p = (n) => String(n).padStart(2, "0");
    return `${p(Math.floor(s / 3600))}:${p(Math.floor(s % 3600 / 60))}:${p(s % 60)}`;
  };
  function buildPrompt(size = "short") {
    const fillerCount = size === "realistic" ? 96 : 0;
    const tabCount = size === "realistic" ? TABS.length : 3;
    const lines = [];
    for (let i = 0; i < fillerCount; i++) lines.push(FILLER[i % FILLER.length]);
    lines.push(...PATTERN);
    return [
      "You route spoken commands for a browser assistant. From the open tabs and the recent activity log, work out what the command refers to and choose one action.",
      "- action: what to do.",
      "- target_tab: number of the tab to act on.",
      "- refers_to: under 12 words, what the vague words in the command point at.",
      "- sensitive: true if the context needed contains personal or financial data.",
      '- route: "local" for a single simple step, "cloud" if it needs multi-step planning.',
      "",
      "OPEN TABS:",
      ...TABS.slice(0, tabCount).map((t, i) => `${i + 1}. ${t}`),
      "",
      "RECENT ACTIVITY (oldest first):",
      ...lines.map((l, i) => `${clock(i)} ${l}`),
      "",
      'COMMAND: "do the rest"'
    ].join("\n");
  }
  function fmtErr(e) {
    const name4 = e?.name || "Error";
    const message = String(e?.message ?? e).slice(0, 500);
    return { ok: false, error: `${name4}: ${message}`, code: e?.code };
  }
  function initAi(config = PLACEHOLDER_CONFIG, beforeGetAi) {
    const app = getApps()[0] ?? initializeApp(config);
    const extra = beforeGetAi ? beforeGetAi(app) : void 0;
    const ai = getAI(app, { backend: new GoogleAIBackend() });
    return { app, ai, extra };
  }
  var models = /* @__PURE__ */ new Map();
  function getModel(ai, mode, image = false, task = "route") {
    const key = `${mode}|${image}|${task}`;
    const schema = task === "pick" ? PICK_SCHEMA : ROUTE_SCHEMA;
    if (!models.has(key)) {
      models.set(
        key,
        getGenerativeModel(ai, {
          mode,
          inCloudParams: {
            model: CLOUD_MODEL,
            generationConfig: {
              responseMimeType: task === "pick" ? "text/x.enum" : "application/json",
              responseSchema: schema
            }
          },
          onDeviceParams: {
            createOptions: createOptions(image),
            promptOptions: { responseConstraint: schema }
          }
        })
      );
    }
    return models.get(key);
  }
  async function runSdk(ai, { mode = InferenceMode.ONLY_ON_DEVICE, size = "short", image = null, task = "route" } = {}) {
    try {
      const model = getModel(ai, mode, !!image, task);
      const prompt = task === "pick" ? buildPickPrompt() : buildPrompt(size);
      const request = image ? [
        "A screenshot of the active tab is attached.\n\n" + prompt,
        { inlineData: { data: image.base64, mimeType: image.mimeType } }
      ] : prompt;
      const t0 = performance.now();
      const result = await model.generateContent(request);
      const ms = Math.round(performance.now() - t0);
      const text = result.response.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
      }
      if (task === "pick") {
        const word = typeof parsed === "string" ? parsed : text.trim();
        return {
          ok: true,
          ms,
          source: result.response.inferenceSource,
          valid: PICK_SCHEMA.enum.includes(word),
          correct: word === EXPECTED_PICK,
          action: word
        };
      }
      return {
        ok: true,
        ms,
        source: result.response.inferenceSource,
        valid: !!parsed,
        correct: parsed?.action === EXPECTED_ACTION,
        action: parsed?.action,
        refersTo: parsed?.refers_to,
        route: parsed?.route
      };
    } catch (e) {
      return fmtErr(e);
    }
  }
  async function probeEnv() {
    const LM = globalThis.LanguageModel;
    const out = { exposed: !!LM };
    if (!LM) return out;
    try {
      out.availabilityText = await LM.availability(createOptions(false));
    } catch (e) {
      out.availabilityText = "error";
      out.availabilityTextError = fmtErr(e).error;
    }
    try {
      out.availabilityImage = await LM.availability(createOptions(true));
    } catch (e) {
      out.availabilityImage = "error";
      out.availabilityImageError = fmtErr(e).error;
    }
    return out;
  }
  async function probeAndCall(ai) {
    const env = await probeEnv();
    if (env.exposed && env.availabilityText === "available") {
      env.noClick = await runSdk(ai, { size: "short" });
    } else {
      env.noClick = { ok: false, skipped: true, error: env.exposed ? `model is "${env.availabilityText}"` : "not exposed" };
    }
    return env;
  }

  // src/sw.js
  var OFFSCREEN_URL = "offscreen.html";
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
  });
  async function ensureOffscreen() {
    const existing = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (existing.length) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      // No reason exists for on-device AI yet; BLOBS is a stand-in for this test.
      reasons: ["BLOBS"],
      justification: "Test whether the on-device model can run in a hidden extension page, since the Prompt API is not available in workers."
    });
  }
  async function closeOffscreen() {
    try {
      await chrome.offscreen.closeDocument();
    } catch {
    }
  }
  var writes = Promise.resolve();
  function updateLoop(fn) {
    writes = writes.then(async () => {
      const { offscreenLoop } = await chrome.storage.local.get("offscreenLoop");
      const next = fn(offscreenLoop ?? { ticks: [] });
      await chrome.storage.local.set({ offscreenLoop: next });
    });
    return writes;
  }
  async function panelIsOpen() {
    try {
      const ctx = await chrome.runtime.getContexts({ contextTypes: ["SIDE_PANEL"] });
      return ctx.length > 0;
    } catch {
      return null;
    }
  }
  async function handle(msg) {
    switch (msg.type) {
      case "probe": {
        const { ai } = initAi();
        return probeAndCall(ai);
      }
      case "offscreen-probe": {
        await ensureOffscreen();
        const reply = await chrome.runtime.sendMessage({ to: "offscreen", type: "probe" });
        const loop = (await chrome.storage.local.get("offscreenLoop")).offscreenLoop;
        if (!loop || loop.done) await closeOffscreen();
        return reply;
      }
      case "offscreen-loop": {
        const prev = (await chrome.storage.local.get("offscreenLoop")).offscreenLoop;
        const stillRunning = prev && !prev.done && Date.now() < prev.startedAt + prev.durationMs + 6e4;
        if (stillRunning) return { ok: false, error: "A hidden-page loop is already running." };
        await ensureOffscreen();
        await chrome.storage.local.set({
          offscreenLoop: {
            startedAt: Date.now(),
            intervalMs: msg.intervalMs,
            durationMs: msg.durationMs,
            done: false,
            ticks: []
          }
        });
        return chrome.runtime.sendMessage({
          to: "offscreen",
          type: "loop",
          intervalMs: msg.intervalMs,
          durationMs: msg.durationMs
        });
      }
      case "tick": {
        const panelOpen = await panelIsOpen();
        await updateLoop((loop) => ({ ...loop, ticks: [...loop.ticks, { ...msg.tick, panelOpen }] }));
        return { ok: true };
      }
      case "loop-done": {
        await updateLoop((loop) => ({ ...loop, done: true }));
        await closeOffscreen();
        return { ok: true };
      }
      default:
        return { ok: false, error: `Unknown message: ${msg.type}` };
    }
  }
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.to !== "sw") return void 0;
    handle(msg).then(sendResponse, (e) => sendResponse(fmtErr(e)));
    return true;
  });
})();
