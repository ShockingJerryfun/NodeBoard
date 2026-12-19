<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowDown, ArrowUp, Plus, Server, Trash2, X } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { record, request } from '@/shared/api/client'
import { message } from '@/shared/format'
import Usage from './Usage.vue'
import { post } from './session'

type Source = 'ssh' | 'local' | 'feed'
type NodeRow = {
  id?: string
  name: string
  address: string
  source: Source
  sshUser?: string
  dmiSudo?: boolean
}
type Draft = NodeRow & { key: string; original?: NodeRow }
const b = useBoard()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const rows = ref<Draft[]>([])
const error = ref('')
const revision = ref('')
const cpu = ref('')
const autoCpu = computed(() => b.state?.service?.autoCpu)
const busy = ref(false)
const pending = ref(false)
const original = ref<NodeRow[]>([])
const removed = computed(() =>
  original.value.filter((item) => !rows.value.some((r) => r.id === item.id)),
)
const modified = computed(() =>
  rows.value.filter(
    (r) => r.original && (r.original.source !== r.source || r.original.address !== r.address),
  ),
)
const samples = computed(() => new Map(b.state?.nodes.map((n) => [n.id, n])))
function status(row: Draft) {
  if (!row.id) return '待接入'
  if (modified.value.includes(row)) return '待更新'
  const node = samples.value.get(row.id)
  if (node?.retrying) return '重试中'
  return node?.online ? '在线' : node?.metrics ? '离线' : '等待采样'
}
function resetFeedback() {
  pending.value = false
  error.value = ''
}
function remove(index: number) {
  resetFeedback()
  rows.value.splice(index, 1)
}
function add() {
  resetFeedback()
  let index = 1
  while (rows.value.some((n) => n.name === 'node' + index)) index++
  rows.value.push({ key: crypto.randomUUID(), name: 'node' + index, address: '', source: 'ssh' })
}
function move(index: number, delta: number) {
  resetFeedback()
  const item = rows.value.splice(index, 1)[0]
  if (item) rows.value.splice(index + delta, 0, item)
}
function sourceChanged(row: Draft) {
  resetFeedback()
  row.dmiSudo = row.source === row.original?.source ? row.original.dmiSudo : false
  if (row.original?.source === row.source) row.address = row.original.address
  else if (row.address === '本机') row.address = ''
}
async function load() {
  error.value = ''
  try {
    const result = await request('admin/nodes')
    if (!record(result) || !Array.isArray(result.nodes) || typeof result.revision !== 'string')
      throw new Error('无法读取节点配置')
    revision.value = result.revision
    cpu.value = typeof result.serviceCpu === 'number' ? String(result.serviceCpu) : ''
    original.value = result.nodes
    rows.value = original.value.map((node) => ({ ...node, key: node.id!, original: node }))
    if (!rows.value.length) add()
  } catch (e) {
    error.value = message(e)
  }
}
onMounted(() => {
  dialog.value?.showModal()
  void load()
})
async function save() {
  if (busy.value || !rows.value.length || !revision.value) return
  if (!pending.value && (removed.value.length || modified.value.length)) {
    pending.value = true
    return
  }
  busy.value = true
  error.value = ''
  try {
    const nodes = rows.value.map(({ id, name, address, source, sshUser, dmiSudo }) => ({
      id,
      name,
      address,
      source,
      sshUser: source === 'ssh' ? (sshUser ?? '') : undefined,
      dmiSudo: source !== 'feed' ? !!dmiSudo : undefined,
    }))
    await post('admin/nodes', {
      revision: revision.value,
      nodes,
      serviceCpu: cpu.value === '' ? null : Number(cpu.value),
    })
    b.reset()
    b.clear()
    b.close()
    await b.refresh(true)
    b.notice('节点配置已保存，采集结果将自动更新')
    emit('close')
  } catch (e) {
    error.value = message(e)
    pending.value = false
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    class="environment"
    ref="dialog"
    aria-labelledby="environment-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <form @submit.prevent="save" @input="resetFeedback">
      <div class="row">
        <h2 id="environment-title">
          <Server :size="19" /> {{ original.length ? '环境配置' : '初始化环境' }}
        </h2>
        <button
          type="button"
          class="icon"
          :disabled="busy"
          aria-label="关闭环境配置"
          @click="emit('close')"
        >
          <X :size="17" />
        </button>
      </div>
      <p>按机柜从上到下的顺序添加节点。保存后自动采集硬件并生成拓扑。</p>
      <fieldset v-if="revision" :disabled="busy" class="environment-body">
        <div class="environment-row" v-for="(row, i) in rows" :key="row.key">
          <div class="environment-order">
            <span>{{ String(i + 1).padStart(2, '0') }}</span>
            <span :class="{ connected: status(row) === '在线' }">{{ status(row) }}</span>
          </div>
          <label
            >节点名称<input v-model.trim="row.name" placeholder="如 node1" maxlength="64" required
          /></label>
          <label
            >IP 地址<input
              v-model.trim="row.address"
              maxlength="128"
              :readonly="row.source === 'feed'"
              :required="row.source === 'ssh'"
              :placeholder="row.source === 'local' ? '本机，可选填' : 'IPv4 或 IPv6'"
          /></label>
          <label
            >采集方式<select v-model="row.source" @change="sourceChanged(row)">
              <option value="ssh">远端 SSH</option>
              <option value="local">本机采集</option>
              <option v-if="row.original?.source === 'feed'" value="feed">管理机转发</option>
            </select></label
          >
          <div class="environment-actions">
            <button
              type="button"
              class="icon"
              :disabled="!i"
              :aria-label="'上移 ' + row.name"
              @click="move(i, -1)"
            >
              <ArrowUp :size="15" />
            </button>
            <button
              type="button"
              class="icon"
              :disabled="i === rows.length - 1"
              :aria-label="'下移 ' + row.name"
              @click="move(i, 1)"
            >
              <ArrowDown :size="15" />
            </button>
            <button
              type="button"
              class="icon remove-node"
              :aria-label="'移除 ' + row.name"
              @click="remove(i)"
            >
              <Trash2 :size="15" />
            </button>
          </div>
          <div class="environment-access" v-if="row.source !== 'feed'">
            <label v-if="row.source === 'ssh'"
              >SSH 用户
              <input
                v-model.trim="row.sshUser"
                maxlength="64"
                placeholder="沿用 SSH 配置"
                autocomplete="off"
              />
            </label>
            <label class="dmi-grant">
              <input v-model="row.dmiSudo" type="checkbox" />使用已有的 sudo 权限读取槽位
            </label>
          </div>
          <div class="probe-usage" v-if="row.id && row.source !== 'local' && status(row) === '在线'">
            <Usage name="远端探针" :usage="samples.get(row.id)?.metrics?.probe" />
          </div>
        </div>
        <button class="secondary" type="button" @click="add()"><Plus :size="16" />添加节点</button>
      </fieldset>
      <p v-else-if="!error">正在读取配置…</p>
      <div v-if="revision" class="service-config">
        <label
          >主服务逻辑 CPU
          <input
            type="number"
            min="0"
            step="1"
            v-model="cpu"
            :placeholder="autoCpu == null ? '自动选择' : '自动 · CPU ' + autoCpu"
            :disabled="busy || autoCpu == null"
          />
        </label>
        <div class="service-notes">
          <Usage name="主服务" :usage="b.state?.service" />
          <small
            >每 {{ b.state?.interval }} 秒采集。主服务和各远端探针默认各绑定一个可用逻辑
            CPU，非独占。留空自动选择，保存后生效。</small
          >
        </div>
      </div>
      <small class="access-help"
        >远端 SSH 使用管理端已信任的主机和密钥，在对端用 Python 3 运行探针。普通账号即可采集，通常无需
        root。完整槽位可能需要预先授权只读 dmidecode。转发节点由管理机连接。</small
      >
      <p v-if="pending" class="warn" role="alert">
        将移除或切换
        {{ [...removed, ...modified].map((n) => n.name).join('、') }}
        的采集源，相关手工连线会一同移除。请确认。
      </p>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <footer class="row">
        <small>共 {{ rows.length }} 台</small>
        <div class="actions">
          <button type="button" class="secondary" :disabled="busy" @click="emit('close')">取消</button>
          <button v-if="!revision && error" class="primary" type="button" @click="load">重试</button>
          <button v-else class="primary" :disabled="busy || !rows.length || !revision">
            {{ busy ? '保存中…' : pending ? '确认保存' : '保存并采集' }}
          </button>
        </div>
      </footer>
    </form>
  </dialog>
</template>
