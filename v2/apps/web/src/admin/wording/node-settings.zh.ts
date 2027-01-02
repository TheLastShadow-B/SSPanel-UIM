const webSocket = {
  name: 'WebSocket',
  inside: { path: '路径', headers: { name: '请求头', inside: { Host: '域名' } } },
};
const grpc = {
  name: 'gRPC',
  inside: { 'grpc-service-name': '服务名', serviceName: '服务名（serviceName）' },
};
const plugin = { name: '插件选项', inside: { mode: '混淆方式', host: '混淆域名' } };

/** What the settings of an open node say. */
export const settingsZh = {
  failed: '节点设置没有加载成功',
  /** Where the address of the node leads to. */
  resolved: { ipv4: '解析到的 IPv4', ipv6: '解析到的 IPv6', none: '没有' },
  problems: {
    empty: '没有协议设置。',
    unreadable: '协议设置读不出来，格式有误。',
    list: '协议设置读不出来，里面是一个列表，不是带名称的设置。',
    single_value: '协议设置读不出来，里面只有一个值，不是带名称的设置。',
  },
  hidden: '已隐藏',
  /** Of an address on the web the host is seen, and this stands behind it. */
  restHidden: '其余已隐藏',
  yes: '是',
  no: '否',
  notSet: '未设置',
  empty: '空',
  /** A text that nobody can see, such as a few spaces. */
  blank: '只有看不见的字符',
  noName: '没有名称',
  item: (number: number) => `第 ${number} 项`,
  /**
   * Every setting that the panel or the program on a node reads, by the name that is written there, in the order in
   * which the page has them. No two beside each other have the same name here. What is missing is shown as it is written.
   */
  names: {
    offset_port_user: '客户连接端口',
    offset_port_node: '节点监听端口',
    host: '域名',
    sni: 'SNI',
    network: '传输方式',
    path: '路径',
    servicename: 'gRPC 服务名',
    security: '传输加密',
    tls: '启用 TLS',
    enable_vless: '启用 VLESS',
    enable_xtls: '启用 XTLS',
    enable_reality: '启用 REALITY',
    flow: '流控',
    fingerprint: '客户端指纹',
    allow_insecure: '跳过证书验证',
    verify_cert: '验证证书',
    method: '加密方式',
    server_key: '服务端密钥',
    encryption: '数据加密',
    congestion_control: '拥塞控制',
    udp: '支持 UDP',
    uot: '用 TCP 传输 UDP',
    obfs: '混淆方式',
    plugin: '插件',
    header: '伪装请求头',
    'ws-opts': webSocket,
    ws_opts: { ...webSocket, name: 'WebSocket（ws_opts）' },
    'grpc-opts': grpc,
    grpc_opts: { ...grpc, name: 'gRPC（grpc_opts）' },
    'h2-opts': { name: 'HTTP/2', inside: {} },
    h2_opts: { name: 'HTTP/2（h2_opts）', inside: {} },
    'http-opts': { name: 'HTTP', inside: {} },
    http_opts: { name: 'HTTP（http_opts）', inside: {} },
    'reality-opts': {
      name: 'REALITY',
      inside: {
        dest: '目标地址',
        server_names: '可用域名',
        public_key: '公钥',
        private_key: '私钥',
        short_ids: '短 ID',
        min_client_ver: '客户端最低版本',
        max_client_ver: '客户端最高版本',
        max_time_diff: '最大时间差（毫秒）',
        proxy_protocol_ver: 'PROXY 协议版本',
      },
    },
    plugin_option: plugin,
    'plugin-opts': { ...plugin, name: '插件选项（plugin-opts）' },
    Hy2Opts: {
      name: 'Hysteria2',
      inside: {
        up_mbps: '上行带宽（Mbps）',
        down_mbps: '下行带宽（Mbps）',
        hop_ports: '跳跃端口',
        hop_interval: '跳跃间隔（秒）',
        obfs: '混淆方式',
        obfs_password: '混淆密码',
        obfs_min_packet_size: '最小混淆包（字节）',
        obfs_max_packet_size: '最大混淆包（字节）',
        masquerade: {
          name: '伪装网站',
          inside: {
            type: '类型',
            url: '网址',
            rewrite_host: '改写域名',
            insecure: '跳过证书验证',
            dir: '文件目录',
            content: '返回内容',
            status_code: '状态码',
          },
        },
      },
    },
  },
};
